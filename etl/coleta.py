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
import zipfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Callable, Iterable, Iterator

import requests
from databricks.sdk import WorkspaceClient
from databricks.sdk.service.sql import StatementState

RAIZ_ETL = Path(__file__).resolve().parent
PASTA_SEEDS = RAIZ_ETL / "seeds"
ARQUIVO_INFRA = RAIZ_ETL / "sql" / "00_infra.sql"

HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; desafio-arko-etl/0.1)"}
TIMEOUT_SEGUNDOS = 180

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

URL_IFDATA = (
    "https://olinda.bcb.gov.br/olinda/servico/IFDATA/versao/v1/odata/"
    "IfDataCadastro(AnoMes=@AnoMes)?@AnoMes={ano_mes}&$format=json"
)

URL_CVM = "https://dados.cvm.gov.br/dados"

# O gráfico mostra até 36 meses; 37 meses de cotas dão o ponto inicial da janela de 36.
MESES_INFORME_DIARIO = 37

URL_YAHOO = "https://query1.finance.yahoo.com/v8/finance/chart/{simbolo}?range=5y&interval=1d&events=div"
YAHOO_PARALELO = 6

NOME_CATALOGO_VALIDO = re.compile(r"^[a-z_][a-z0-9_]*$")
# ISIN de cota de FII: BR + 4 letras do código + CTF + 3 caracteres. O ticker é o código + "11".
ISIN_FII = re.compile(r"^BR([A-Z]{4})CTF[0-9A-Z]{3}$")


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


@dataclass
class Contexto:
    """Estado compartilhado entre as fontes de uma mesma coleta."""

    cliente: WorkspaceClient
    catalogo: str
    hoje: date
    # Arquivos pequenos que outras fontes precisam ler (ex.: a lista de tickers vem do FCA).
    guardados: dict[str, list[Arquivo]] = field(default_factory=dict)
    # Observações que vão para o manifesto (ex.: tickers sem cotação).
    observacoes: dict[str, list[str]] = field(default_factory=dict)


# ---------------------------------------------------------------------------
# Download
# ---------------------------------------------------------------------------


def baixar(url: str, tentativas: int = 3) -> requests.Response:
    """Baixa uma URL com novas tentativas em caso de erro de rede, HTTP 429 ou 5xx."""
    ultimo_erro: Exception | None = None
    for tentativa in range(1, tentativas + 1):
        try:
            resposta = requests.get(url, headers=HEADERS, timeout=TIMEOUT_SEGUNDOS)
            if resposta.status_code < 500 and resposta.status_code != 429:
                return resposta
            ultimo_erro = RuntimeError(f"HTTP {resposta.status_code}")
        except requests.RequestException as erro:
            ultimo_erro = erro
        if tentativa < tentativas:
            time.sleep(2**tentativa)
    raise RuntimeError(f"Falha ao baixar {url} após {tentativas} tentativas: {ultimo_erro}")


def baixar_obrigatorio(url: str) -> bytes:
    resposta = baixar(url)
    resposta.raise_for_status()
    return resposta.content


def baixar_opcional(url: str) -> bytes | None:
    """Baixa a URL; devolve None se o arquivo não existir (HTTP 404)."""
    resposta = baixar(url)
    if resposta.status_code == 404:
        return None
    resposta.raise_for_status()
    return resposta.content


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


def meses_anteriores(hoje: date, quantidade: int) -> list[tuple[int, int]]:
    """Os `quantidade` meses até o mês atual, do mais antigo ao mais recente."""
    ano, mes = hoje.year, hoje.month
    meses = []
    for _ in range(quantidade):
        meses.append((ano, mes))
        ano, mes = (ano, mes - 1) if mes > 1 else (ano - 1, 12)
    return list(reversed(meses))


def ler_seed_csv(nome: str) -> list[dict[str, str]]:
    with open(PASTA_SEEDS / nome, encoding="utf-8", newline="") as arquivo:
        return list(csv.DictReader(arquivo))


def ler_csv_de_zip(conteudo: bytes, sufixo: str) -> list[dict[str, str]]:
    """Lê o CSV (latin-1, separado por ;) cujo nome termina com `sufixo` dentro de um zip."""
    with zipfile.ZipFile(io.BytesIO(conteudo)) as z:
        nomes = [n for n in z.namelist() if n.endswith(sufixo)]
        if not nomes:
            raise RuntimeError(f"Arquivo *{sufixo} não encontrado no zip.")
        with z.open(nomes[0]) as f:
            return list(csv.DictReader(io.TextIOWrapper(f, encoding="latin-1"), delimiter=";"))


# ---------------------------------------------------------------------------
# Fontes
# ---------------------------------------------------------------------------


def coletar_seeds(ctx: Contexto) -> Iterator[Arquivo]:
    """Envia os arquivos curados do repositório (etl/seeds), exceto a documentação."""
    for caminho in sorted(PASTA_SEEDS.iterdir()):
        if caminho.is_file() and caminho.suffix.lower() in {".csv", ".json"}:
            print(f"  {caminho.name}")
            yield Arquivo(nome=caminho.name, url=None, conteudo=caminho.read_bytes())


def coletar_sgs(ctx: Contexto) -> Iterator[Arquivo]:
    """Baixa cada série listada em seeds/series_sgs.csv, em janelas de até 5 anos."""
    for serie in ler_seed_csv("series_sgs.csv"):
        codigo = int(serie["codigo"])
        inicio = date.fromisoformat(serie["data_inicio"])
        for ini, fim in janelas(inicio, ctx.hoje, JANELA_SGS_ANOS):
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
            print(f"  sgs {codigo} {ini}..{fim}: {len(dados)} valores")
            yield Arquivo(nome=f"sgs_{codigo}_{ini:%Y%m%d}_{fim:%Y%m%d}.json", url=url, conteudo=resposta.content)


def coletar_tesouro(ctx: Contexto) -> Iterator[Arquivo]:
    """Baixa o histórico completo de preços e taxas do Tesouro Direto."""
    conteudo = baixar_obrigatorio(URL_TESOURO)
    print(f"  tesouro: {len(conteudo):,} bytes")
    yield Arquivo(nome="PrecoTaxaTesouroDireto.csv", url=URL_TESOURO, conteudo=conteudo)


def coletar_bcb_ifdata(ctx: Contexto) -> Iterator[Arquivo]:
    """Cadastro de instituições do IF.data (segmento prudencial S1-S5) do trimestre mais recente publicado."""
    # O IF.data publica por mês de fim de trimestre (03, 06, 09, 12); começa pelo trimestre atual.
    ano, mes = ctx.hoje.year, ((ctx.hoje.month - 1) // 3 + 1) * 3
    for _ in range(8):  # volta até 2 anos procurando o último trimestre com dados
        ano_mes = f"{ano}{mes:02d}"
        url = URL_IFDATA.format(ano_mes=ano_mes)
        conteudo = baixar_obrigatorio(url)
        quantidade = len(json.loads(conteudo).get("value", []))
        if quantidade:
            print(f"  IF.data {ano_mes}: {quantidade} instituições")
            yield Arquivo(nome=f"ifdata_cadastro_{ano_mes}.json", url=url, conteudo=conteudo)
            return
        ano, mes = (ano, mes - 3) if mes > 3 else (ano - 1, mes + 9)
    raise RuntimeError("Nenhum trimestre do IF.data com dados nos últimos 2 anos.")


def coletar_cvm_anual(caminho: str, padrao: str, anos: Iterable[int], obrigatorio_um: bool = True,
                      guardar_em: tuple[Contexto, str] | None = None) -> Iterator[Arquivo]:
    """Baixa arquivos anuais da CVM (ex.: extrato_fi_{ano}.csv). Anos sem arquivo são ignorados."""
    encontrados = 0
    for ano in anos:
        nome = padrao.format(ano=ano)
        url = f"{URL_CVM}/{caminho}/{nome}"
        conteudo = baixar_opcional(url)
        if conteudo is None:
            print(f"  {nome}: não publicado, ignorado")
            continue
        encontrados += 1
        print(f"  {nome}: {len(conteudo):,} bytes")
        arquivo = Arquivo(nome=nome, url=url, conteudo=conteudo)
        if guardar_em:
            ctx, chave = guardar_em
            ctx.guardados.setdefault(chave, []).append(arquivo)
        yield arquivo
    if obrigatorio_um and not encontrados:
        raise RuntimeError(f"Nenhum arquivo {padrao} encontrado em {caminho}.")


def coletar_cvm_fi_cadastro(ctx: Contexto) -> Iterator[Arquivo]:
    """Cadastro de fundos e classes no formato da Resolução CVM 175."""
    url = f"{URL_CVM}/FI/CAD/DADOS/registro_fundo_classe.zip"
    conteudo = baixar_obrigatorio(url)
    print(f"  registro_fundo_classe.zip: {len(conteudo):,} bytes")
    yield Arquivo(nome="registro_fundo_classe.zip", url=url, conteudo=conteudo)


def coletar_cvm_fi_extrato(ctx: Contexto) -> Iterator[Arquivo]:
    """Extrato de informações dos fundos (prazo de resgate, fundo de cotas, aplicação mínima)."""
    anos = [ctx.hoje.year - 1, ctx.hoje.year]
    yield from coletar_cvm_anual("FI/DOC/EXTRATO/DADOS", "extrato_fi_{ano}.csv", anos)


def arquivos_no_volume(ctx: Contexto, fonte: str) -> set[str]:
    """Nomes de arquivo já enviados em qualquer coleta anterior da fonte."""
    raiz = f"/Volumes/{ctx.catalogo}/bronze/landing/{fonte}"
    nomes: set[str] = set()
    try:
        for coleta in ctx.cliente.files.list_directory_contents(raiz):
            if coleta.is_directory:
                for arquivo in ctx.cliente.files.list_directory_contents(coleta.path):
                    nomes.add(arquivo.name)
    except Exception:  # a pasta ainda não existe
        pass
    return nomes


def coletar_cvm_fi_inf_diario(ctx: Contexto) -> Iterator[Arquivo]:
    """Informe diário (cota, patrimônio, cotistas) dos últimos 37 meses.

    Meses fechados já enviados numa coleta anterior não são baixados de novo; os dois meses mais
    recentes sempre são, porque a CVM ainda os atualiza.
    """
    existentes = arquivos_no_volume(ctx, "cvm_fi_inf_diario")
    meses = meses_anteriores(ctx.hoje, MESES_INFORME_DIARIO)
    recentes = set(meses[-2:])
    for ano, mes in meses:
        nome = f"inf_diario_fi_{ano}{mes:02d}.zip"
        if (ano, mes) not in recentes and nome in existentes:
            print(f"  {nome}: já enviado em coleta anterior, mantido")
            continue
        url = f"{URL_CVM}/FI/DOC/INF_DIARIO/DADOS/{nome}"
        conteudo = baixar_opcional(url)
        if conteudo is None:
            print(f"  {nome}: não publicado, ignorado")
            continue
        print(f"  {nome}: {len(conteudo):,} bytes")
        yield Arquivo(nome=nome, url=url, conteudo=conteudo)


def coletar_cvm_fii_mensal(ctx: Contexto) -> Iterator[Arquivo]:
    """Informe mensal dos FIIs: segmento, ISIN, cotistas, composição do ativo, dividend yield sobre o PL."""
    anos = [ctx.hoje.year - 1, ctx.hoje.year]
    yield from coletar_cvm_anual("FII/DOC/INF_MENSAL/DADOS", "inf_mensal_fii_{ano}.zip", anos,
                                 guardar_em=(ctx, "cvm_fii_mensal"))


def coletar_cvm_fii_trimestral(ctx: Contexto) -> Iterator[Arquivo]:
    """Informe trimestral dos FIIs: imóveis (endereço, vacância) e inquilinos (participação na receita)."""
    anos = [ctx.hoje.year - 1, ctx.hoje.year]
    yield from coletar_cvm_anual("FII/DOC/INF_TRIMESTRAL/DADOS", "inf_trimestral_fii_{ano}.zip", anos)


def coletar_cvm_cia_cadastro(ctx: Contexto) -> Iterator[Arquivo]:
    """Cadastro de companhias abertas (setor de atividade, situação)."""
    url = f"{URL_CVM}/CIA_ABERTA/CAD/DADOS/cad_cia_aberta.csv"
    conteudo = baixar_obrigatorio(url)
    print(f"  cad_cia_aberta.csv: {len(conteudo):,} bytes")
    yield Arquivo(nome="cad_cia_aberta.csv", url=url, conteudo=conteudo)


def coletar_cvm_cia_fca(ctx: Contexto) -> Iterator[Arquivo]:
    """Formulário cadastral: códigos de negociação e segmento de listagem de cada ação."""
    anos = [ctx.hoje.year - 1, ctx.hoje.year]
    yield from coletar_cvm_anual("CIA_ABERTA/DOC/FCA/DADOS", "fca_cia_aberta_{ano}.zip", anos,
                                 guardar_em=(ctx, "cvm_cia_fca"))


def coletar_cvm_cia_dfp(ctx: Contexto) -> Iterator[Arquivo]:
    """Demonstrações financeiras anuais dos dois últimos exercícios fechados."""
    anos = [ctx.hoje.year - 2, ctx.hoje.year - 1]
    yield from coletar_cvm_anual("CIA_ABERTA/DOC/DFP/DADOS", "dfp_cia_aberta_{ano}.zip", anos)


def arquivos_guardados_ou_do_volume(ctx: Contexto, fonte: str) -> list[Arquivo]:
    """Arquivos de uma fonte desta coleta ou, se a fonte não foi coletada agora, da última coleta no Volume."""
    if fonte in ctx.guardados:
        return ctx.guardados[fonte]
    raiz = f"/Volumes/{ctx.catalogo}/bronze/landing/{fonte}"
    coletas = sorted(c.path for c in ctx.cliente.files.list_directory_contents(raiz) if c.is_directory)
    if not coletas:
        raise RuntimeError(f"A fonte {fonte} não foi coletada; rode a coleta dela antes.")
    arquivos = []
    for item in ctx.cliente.files.list_directory_contents(coletas[-1]):
        if item.name.endswith(".zip"):
            conteudo = ctx.cliente.files.download(item.path).contents.read()
            arquivos.append(Arquivo(nome=item.name, url=None, conteudo=conteudo))
    return arquivos


def tickers_acoes(ctx: Contexto) -> set[str]:
    """Ações e units negociadas em bolsa, pelo FCA mais recente de cada companhia."""
    tickers: set[str] = set()
    for arquivo in arquivos_guardados_ou_do_volume(ctx, "cvm_cia_fca"):
        for linha in ler_csv_de_zip(arquivo.conteudo, "valor_mobiliario_" + arquivo.nome[-8:-4] + ".csv"):
            tipo = linha["Valor_Mobiliario"]
            codigo = (linha["Codigo_Negociacao"] or "").strip().upper()
            if (
                tipo.startswith(("Ações", "Units"))
                and linha["Mercado"] == "Bolsa"
                and not linha["Data_Fim_Negociacao"]
                and re.fullmatch(r"[A-Z][A-Z0-9]{3}\d{1,2}", codigo)  # ex.: PETR4, B3SA3, TAEE11
            ):
                tickers.add(codigo)
    return tickers


def tickers_fiis(ctx: Contexto) -> set[str]:
    """FIIs negociados em bolsa, com o ticker tirado do ISIN da cota."""
    tickers: set[str] = set()
    for arquivo in arquivos_guardados_ou_do_volume(ctx, "cvm_fii_mensal"):
        for linha in ler_csv_de_zip(arquivo.conteudo, "geral_" + arquivo.nome[-8:-4] + ".csv"):
            achado = ISIN_FII.match((linha["Codigo_ISIN"] or "").strip().upper())
            if achado and linha["Mercado_Negociacao_Bolsa"] == "S":
                tickers.add(achado.group(1) + "11")
    return tickers


def coletar_cotacoes(ctx: Contexto) -> Iterator[Arquivo]:
    """Preços diários e proventos de 5 anos (Yahoo Finance) de ações, FIIs e índices de referência.

    A lista de ações vem do FCA e a de FIIs do informe mensal (ISIN), então precisa dessas fontes
    na mesma coleta ou numa coleta anterior. Os índices vêm de seeds/indices_referencia.csv.
    """
    indices = [linha["simbolo_yahoo"] for linha in ler_seed_csv("indices_referencia.csv")]
    simbolos = sorted(f"{t}.SA" for t in tickers_acoes(ctx) | tickers_fiis(ctx)) + indices
    print(f"  {len(simbolos)} símbolos para consultar")

    def buscar(simbolo: str) -> tuple[str, bytes | None]:
        resposta = baixar(URL_YAHOO.format(simbolo=requests.utils.quote(simbolo)))
        if resposta.status_code != 200:
            return simbolo, None
        dados = resposta.json().get("chart", {}).get("result") or []
        if not dados or not dados[0].get("timestamp"):
            return simbolo, None
        return simbolo, resposta.content

    sem_dados = []
    with ThreadPoolExecutor(max_workers=YAHOO_PARALELO) as executor:
        for simbolo, conteudo in executor.map(buscar, simbolos):
            if conteudo is None:
                sem_dados.append(simbolo)
                continue
            nome = simbolo.replace("^", "INDICE-") + ".json"
            yield Arquivo(nome=nome, url=URL_YAHOO.format(simbolo=simbolo), conteudo=conteudo)
    ctx.observacoes["sem_dados"] = sem_dados
    print(f"  {len(simbolos) - len(sem_dados)} com cotação, {len(sem_dados)} sem dados no Yahoo")


FONTES: dict[str, Callable[[Contexto], Iterator[Arquivo]]] = {
    "seeds": coletar_seeds,
    "sgs": coletar_sgs,
    "tesouro": coletar_tesouro,
    "bcb_ifdata": coletar_bcb_ifdata,
    "cvm_fi_cadastro": coletar_cvm_fi_cadastro,
    "cvm_fi_extrato": coletar_cvm_fi_extrato,
    "cvm_fi_inf_diario": coletar_cvm_fi_inf_diario,
    "cvm_fii_mensal": coletar_cvm_fii_mensal,
    "cvm_fii_trimestral": coletar_cvm_fii_trimestral,
    "cvm_cia_cadastro": coletar_cvm_cia_cadastro,
    "cvm_cia_fca": coletar_cvm_cia_fca,
    "cvm_cia_dfp": coletar_cvm_cia_dfp,
    "cotacoes": coletar_cotacoes,  # depois de cvm_cia_fca e cvm_fii_mensal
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
    print(f"Criando catálogo, schemas e Volumes em {catalogo} (se ainda não existirem)...")
    for comando in comandos_infra(catalogo):
        executar_sql(cliente, warehouse_id, comando)


def enviar(ctx: Contexto, fonte: str, coleta_id: str, arquivos: Iterable[Arquivo]) -> list[ArquivoEnviado]:
    """Envia cada arquivo assim que é baixado, e no fim grava o manifesto da coleta."""
    pasta = f"/Volumes/{ctx.catalogo}/bronze/landing/{fonte}/{coleta_id}"
    enviados = []
    for arquivo in arquivos:
        caminho = f"{pasta}/{arquivo.nome}"
        ctx.cliente.files.upload(caminho, io.BytesIO(arquivo.conteudo), overwrite=True)
        enviados.append(
            ArquivoEnviado(
                nome=arquivo.nome,
                url=arquivo.url,
                bytes=len(arquivo.conteudo),
                sha256=hashlib.sha256(arquivo.conteudo).hexdigest(),
                caminho_volume=caminho,
            )
        )
    if not enviados:
        return enviados
    manifesto = {
        "fonte": fonte,
        "coleta_id": coleta_id,
        "coletado_em": datetime.now(timezone.utc).isoformat(),
        "arquivos": [asdict(e) for e in enviados],
        "observacoes": ctx.observacoes.pop("sem_dados", []),
    }
    ctx.cliente.files.upload(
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
    ctx = Contexto(cliente=cliente, catalogo=catalogo, hoje=date.today())
    print(f"Coleta {coleta_id}")
    # A ordem de FONTES respeita as dependências (cotações depois de FCA e FII mensal).
    for fonte in [f for f in FONTES if f in fontes]:
        inicio = time.monotonic()
        print(f"Baixando {fonte}...")
        enviados = enviar(ctx, fonte, coleta_id, FONTES[fonte](ctx))
        total = sum(e.bytes for e in enviados)
        print(f"  {fonte}: {len(enviados)} arquivo(s) novos, {total:,} bytes, em {time.monotonic() - inicio:.0f}s")
    return coleta_id


def argumentos(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--profile", default=None, help="Perfil do Databricks CLI (ex.: arko).")
    parser.add_argument("--catalogo", default="arko", help="Catálogo do Unity Catalog. Padrão: arko.")
    parser.add_argument("--warehouse-id", default=None, help="SQL Warehouse. Padrão: o primeiro do workspace.")
    parser.add_argument("--fontes", default=",".join(FONTES), help=f"Fontes separadas por vírgula. Padrão: todas ({','.join(FONTES)}).")
    parser.add_argument("--recriar", action="store_true", help="Apaga os schemas do catálogo antes de coletar.")
    args = parser.parse_args(argv)
    args.fontes = validar_fontes(parser, args.fontes)
    return args


def validar_fontes(parser: argparse.ArgumentParser, texto: str) -> list[str]:
    fontes = [f.strip() for f in texto.split(",") if f.strip()]
    desconhecidas = set(fontes) - set(FONTES)
    if desconhecidas:
        parser.error(f"Fontes desconhecidas: {', '.join(sorted(desconhecidas))}")
    return fontes


def main(argv: list[str] | None = None) -> int:
    args = argumentos(argv)
    cliente = WorkspaceClient(profile=args.profile)
    warehouse_id = escolher_warehouse(cliente, args.warehouse_id)
    coletar(cliente, warehouse_id, args.catalogo, args.fontes, args.recriar)
    return 0


if __name__ == "__main__":
    sys.exit(main())
