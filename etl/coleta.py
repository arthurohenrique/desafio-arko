"""Coleta os arquivos brutos das fontes públicas e envia para o Volume de landing no Databricks.

Roda fora do Databricks porque o compute serverless do Free Edition não tem saída para a
internet (ver docs/decisoes.md, D-009). Não transforma nenhum dado: grava cada arquivo
exatamente como veio da fonte, mais um manifesto com URL, tamanho e hash SHA-256.

Estrutura no Volume:
    /Volumes/<catalogo>/bronze/landing/<fonte>/<coleta_id>/<arquivo>
    /Volumes/<catalogo>/bronze/landing/<fonte>/<coleta_id>/manifesto.json

Uso direto (normalmente é chamado por executar.py):
    python coleta.py --profile arko --catalogo arko
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import re
import sys
import time
from dataclasses import asdict, dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Callable, Iterator

import requests
from databricks.sdk import WorkspaceClient
from databricks.sdk.service.sql import StatementState

RAIZ_ETL = Path(__file__).resolve().parent
PASTA_SEEDS = RAIZ_ETL / "seeds"
ARQUIVO_INFRA = RAIZ_ETL / "sql" / "00_infra.sql"

HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; desafio-arko-etl/0.1)"}
TIMEOUT_SEGUNDOS = 120

URL_SGS = (
    "https://api.bcb.gov.br/dados/serie/bcdata.sgs.{codigo}/dados"
    "?formato=json&dataInicial={inicio}&dataFinal={fim}"
)
# A API do SGS aceita no máximo 10 anos por consulta em séries diárias. Janelas de 5 anos
# deixam margem e mantêm cada arquivo pequeno.
JANELA_SGS_ANOS = 5

URL_TESOURO = (
    "https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3"
    "/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/PrecoTaxaTesouroDireto.csv"
)

NOME_CATALOGO_VALIDO = re.compile(r"^[a-z_][a-z0-9_]*$")


@dataclass
class Arquivo:
    """Um arquivo bruto pronto para envio ao Volume."""

    nome: str
    url: str | None
    conteudo: bytes


@dataclass
class ArquivoEnviado:
    """Linha do manifesto de uma coleta."""

    nome: str
    url: str | None
    bytes: int
    sha256: str
    caminho_volume: str


# ---------------------------------------------------------------------------
# Download
# ---------------------------------------------------------------------------


def baixar(url: str, tentativas: int = 3) -> requests.Response:
    """Baixa uma URL com novas tentativas em caso de erro de rede ou HTTP 5xx."""
    ultimo_erro: Exception | None = None
    for tentativa in range(1, tentativas + 1):
        try:
            resposta = requests.get(url, headers=HEADERS, timeout=TIMEOUT_SEGUNDOS)
            if resposta.status_code < 500:
                return resposta
            ultimo_erro = RuntimeError(f"HTTP {resposta.status_code}")
        except requests.RequestException as erro:
            ultimo_erro = erro
        if tentativa < tentativas:
            time.sleep(2**tentativa)
    raise RuntimeError(f"Falha ao baixar {url} após {tentativas} tentativas: {ultimo_erro}")


def janelas(inicio: date, fim: date, anos: int) -> Iterator[tuple[date, date]]:
    """Divide [inicio, fim] em janelas consecutivas de até `anos` anos, sem sobreposição."""
    atual = inicio
    while atual <= fim:
        try:
            proxima = atual.replace(year=atual.year + anos)
        except ValueError:  # 29/02 num ano que não é bissexto
            proxima = atual.replace(year=atual.year + anos, day=28)
        fim_janela = min(proxima - timedelta(days=1), fim)
        yield atual, fim_janela
        atual = fim_janela + timedelta(days=1)


def ler_seed_csv(nome: str) -> list[dict[str, str]]:
    with open(PASTA_SEEDS / nome, encoding="utf-8", newline="") as arquivo:
        return list(csv.DictReader(arquivo))


def coletar_sgs(ate: date) -> list[Arquivo]:
    """Baixa cada série listada em seeds/series_sgs.csv, em janelas de até 5 anos."""
    arquivos: list[Arquivo] = []
    for serie in ler_seed_csv("series_sgs.csv"):
        codigo = int(serie["codigo"])
        inicio = date.fromisoformat(serie["data_inicio"])
        for ini, fim in janelas(inicio, ate, JANELA_SGS_ANOS):
            url = URL_SGS.format(codigo=codigo, inicio=f"{ini:%d/%m/%Y}", fim=f"{fim:%d/%m/%Y}")
            resposta = baixar(url)
            if resposta.status_code == 404:
                # O SGS responde 404 quando a janela não tem nenhum valor publicado.
                print(f"  sgs {codigo} {ini}..{fim}: sem dados na janela, ignorada")
                continue
            resposta.raise_for_status()
            dados = resposta.json()
            if not isinstance(dados, list):
                raise RuntimeError(f"Resposta inesperada do SGS para {url}: {str(dados)[:300]}")
            nome = f"sgs_{codigo}_{ini:%Y%m%d}_{fim:%Y%m%d}.json"
            arquivos.append(Arquivo(nome=nome, url=url, conteudo=resposta.content))
            print(f"  sgs {codigo} {ini}..{fim}: {len(dados)} valores")
    return arquivos


def coletar_tesouro(ate: date) -> list[Arquivo]:
    """Baixa o histórico completo de preços e taxas do Tesouro Direto."""
    resposta = baixar(URL_TESOURO)
    resposta.raise_for_status()
    print(f"  tesouro: {len(resposta.content):,} bytes")
    return [Arquivo(nome="PrecoTaxaTesouroDireto.csv", url=URL_TESOURO, conteudo=resposta.content)]


def coletar_seeds(ate: date) -> list[Arquivo]:
    """Envia os arquivos curados do repositório (etl/seeds), exceto a documentação."""
    arquivos = []
    for caminho in sorted(PASTA_SEEDS.iterdir()):
        if caminho.is_file() and caminho.suffix.lower() in {".csv", ".json"}:
            arquivos.append(Arquivo(nome=caminho.name, url=None, conteudo=caminho.read_bytes()))
            print(f"  seeds: {caminho.name}")
    return arquivos


FONTES: dict[str, Callable[[date], list[Arquivo]]] = {
    "seeds": coletar_seeds,
    "sgs": coletar_sgs,
    "tesouro": coletar_tesouro,
}


# ---------------------------------------------------------------------------
# Databricks
# ---------------------------------------------------------------------------


def validar_catalogo(catalogo: str) -> str:
    if not NOME_CATALOGO_VALIDO.match(catalogo):
        raise ValueError(f"Nome de catálogo inválido: {catalogo!r}")
    return catalogo


def escolher_warehouse(cliente: WorkspaceClient, warehouse_id: str | None) -> str:
    """Usa o warehouse informado ou, se não houver, o primeiro do workspace."""
    if warehouse_id:
        return warehouse_id
    warehouses = list(cliente.warehouses.list())
    if not warehouses:
        raise RuntimeError("Nenhum SQL Warehouse encontrado no workspace.")
    return warehouses[0].id


def executar_sql(cliente: WorkspaceClient, warehouse_id: str, comando: str) -> None:
    """Executa um comando SQL e espera terminar. Levanta erro se o comando falhar."""
    resposta = cliente.statement_execution.execute_statement(
        statement=comando, warehouse_id=warehouse_id, wait_timeout="50s"
    )
    estado = resposta.status.state if resposta.status else None
    while estado in (StatementState.PENDING, StatementState.RUNNING):
        time.sleep(2)
        resposta = cliente.statement_execution.get_statement(resposta.statement_id)
        estado = resposta.status.state if resposta.status else None
    if estado != StatementState.SUCCEEDED:
        mensagem = resposta.status.error.message if resposta.status and resposta.status.error else estado
        raise RuntimeError(f"Falha ao executar SQL ({mensagem}):\n{comando}")


def comandos_infra(catalogo: str) -> list[str]:
    """Lê sql/00_infra.sql, remove comentários e separa os comandos."""
    linhas = [
        linha for linha in ARQUIVO_INFRA.read_text(encoding="utf-8").splitlines()
        if not linha.strip().startswith("--")
    ]
    texto = "\n".join(linhas).replace("{catalogo}", catalogo)
    return [comando.strip() for comando in texto.split(";") if comando.strip()]


def preparar_infra(cliente: WorkspaceClient, warehouse_id: str, catalogo: str, recriar: bool) -> None:
    if recriar:
        print(f"Apagando os schemas do catálogo {catalogo} para rodar do zero...")
        for schema in ("bronze", "silver", "gold", "config", "ops"):
            executar_sql(cliente, warehouse_id, f"DROP SCHEMA IF EXISTS {catalogo}.{schema} CASCADE")
    print(f"Criando catálogo, schemas e Volume em {catalogo} (se ainda não existirem)...")
    for comando in comandos_infra(catalogo):
        executar_sql(cliente, warehouse_id, comando)


def enviar(cliente: WorkspaceClient, catalogo: str, fonte: str, coleta_id: str,
           arquivos: list[Arquivo]) -> list[ArquivoEnviado]:
    pasta = f"/Volumes/{catalogo}/bronze/landing/{fonte}/{coleta_id}"
    enviados = []
    for arquivo in arquivos:
        caminho = f"{pasta}/{arquivo.nome}"
        cliente.files.upload(caminho, io.BytesIO(arquivo.conteudo), overwrite=True)
        enviados.append(
            ArquivoEnviado(
                nome=arquivo.nome,
                url=arquivo.url,
                bytes=len(arquivo.conteudo),
                sha256=hashlib.sha256(arquivo.conteudo).hexdigest(),
                caminho_volume=caminho,
            )
        )
    manifesto = {
        "fonte": fonte,
        "coleta_id": coleta_id,
        "coletado_em": datetime.now(timezone.utc).isoformat(),
        "arquivos": [asdict(e) for e in enviados],
    }
    cliente.files.upload(
        f"{pasta}/manifesto.json",
        io.BytesIO(json.dumps(manifesto, ensure_ascii=False, indent=2).encode("utf-8")),
        overwrite=True,
    )
    return enviados


def coletar(cliente: WorkspaceClient, warehouse_id: str, catalogo: str, fontes: list[str],
            recriar: bool = False) -> str:
    """Prepara a infraestrutura, baixa as fontes e envia para o Volume. Devolve o id da coleta."""
    catalogo = validar_catalogo(catalogo)
    preparar_infra(cliente, warehouse_id, catalogo, recriar)

    coleta_id = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    hoje = date.today()
    print(f"Coleta {coleta_id}")
    for fonte in fontes:
        print(f"Baixando {fonte}...")
        arquivos = FONTES[fonte](hoje)
        if not arquivos:
            raise RuntimeError(f"A fonte {fonte} não devolveu nenhum arquivo.")
        enviados = enviar(cliente, catalogo, fonte, coleta_id, arquivos)
        total = sum(e.bytes for e in enviados)
        print(f"  enviados {len(enviados)} arquivo(s), {total:,} bytes, para landing/{fonte}/{coleta_id}")
    return coleta_id


def argumentos(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--profile", default=None, help="Perfil do Databricks CLI (ex.: arko).")
    parser.add_argument("--catalogo", default="arko", help="Catálogo do Unity Catalog. Padrão: arko.")
    parser.add_argument("--warehouse-id", default=None, help="SQL Warehouse. Padrão: o primeiro do workspace.")
    parser.add_argument("--fontes", default=",".join(FONTES), help=f"Fontes separadas por vírgula. Padrão: {','.join(FONTES)}.")
    parser.add_argument("--recriar", action="store_true", help="Apaga os schemas do catálogo antes de coletar.")
    args = parser.parse_args(argv)
    args.fontes = [f.strip() for f in args.fontes.split(",") if f.strip()]
    desconhecidas = set(args.fontes) - set(FONTES)
    if desconhecidas:
        parser.error(f"Fontes desconhecidas: {', '.join(sorted(desconhecidas))}")
    return args


def main(argv: list[str] | None = None) -> int:
    args = argumentos(argv)
    cliente = WorkspaceClient(profile=args.profile)
    warehouse_id = escolher_warehouse(cliente, args.warehouse_id)
    coletar(cliente, warehouse_id, args.catalogo, args.fontes, args.recriar)
    return 0


if __name__ == "__main__":
    sys.exit(main())
