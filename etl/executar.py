"""Roda o ETL completo com um único comando: coleta, deploy do Job e execução do Job.

Etapas:
  1. Coleta (fora do Databricks): cria catálogo, schemas e Volume se faltarem, baixa as
     fontes públicas e envia os arquivos brutos para o Volume (ver coleta.py e D-009).
  2. Deploy: publica os notebooks e o Job definidos em databricks.yml (Asset Bundle).
  3. Execução: roda o Job no compute serverless (config → bronze → silver → gold → qualidade)
     e espera terminar.

Exemplos:
    python executar.py --profile arko               # roda tudo
    python executar.py --profile arko --recriar     # apaga os schemas e roda do zero
    python executar.py --profile arko --sem-coleta  # reprocessa só os arquivos já enviados
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys

from databricks.sdk import WorkspaceClient

import coleta

RAIZ_ETL = coleta.RAIZ_ETL
NOME_JOB = "etl_arko"


def databricks_cli(argumentos: list[str], profile: str | None) -> None:
    executavel = shutil.which("databricks")
    if not executavel:
        raise RuntimeError("Databricks CLI não encontrado no PATH. Instale e rode 'databricks auth login'.")
    comando = [executavel, *argumentos]
    if profile:
        comando += ["--profile", profile]
    print("$ databricks " + " ".join(comando[1:]), flush=True)
    subprocess.run(comando, cwd=RAIZ_ETL, check=True)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--profile", default=None, help="Perfil do Databricks CLI (ex.: arko).")
    parser.add_argument("--catalogo", default="arko", help="Catálogo do Unity Catalog. Padrão: arko.")
    parser.add_argument("--warehouse-id", default=None, help="SQL Warehouse. Padrão: o primeiro do workspace.")
    parser.add_argument("--fontes", default=",".join(coleta.FONTES), help="Fontes a coletar, separadas por vírgula.")
    parser.add_argument("--recriar", action="store_true", help="Apaga os schemas do catálogo antes de coletar.")
    parser.add_argument("--sem-coleta", action="store_true", help="Pula a coleta e reprocessa os arquivos já enviados.")
    args = parser.parse_args(argv)

    catalogo = coleta.validar_catalogo(args.catalogo)
    if args.recriar and args.sem_coleta:
        parser.error("--recriar apaga os arquivos do Volume; não combina com --sem-coleta.")

    if not args.sem_coleta:
        cliente = WorkspaceClient(profile=args.profile)
        warehouse_id = coleta.escolher_warehouse(cliente, args.warehouse_id)
        fontes = [f.strip() for f in args.fontes.split(",") if f.strip()]
        coleta.coletar(cliente, warehouse_id, catalogo, fontes, args.recriar)

    # O SDK e o CLI leem o perfil; o bundle recebe o catálogo como variável.
    os.environ.setdefault("PYTHONIOENCODING", "utf-8")
    variavel = f"--var=catalogo={catalogo}"
    databricks_cli(["bundle", "deploy", variavel], args.profile)
    databricks_cli(["bundle", "run", NOME_JOB, variavel], args.profile)
    print("ETL concluído.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
