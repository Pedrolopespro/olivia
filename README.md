# Olivia

Gestão interna de licitações para empresas clientes, carteira de investidores e financeiro da operação.

- **Interface:** React 19 + [Astryx](https://github.com/meta/astryx) (tema neutro) + Vite
- **Servidor:** FastAPI (Python 3.12) + PostgreSQL 16
- **Robô de análise e n8n:** reaproveitados da instalação de editais (mesma VPS)

## Rodar
```sh
cp .env.exemplo .env   # preencha as variáveis
docker compose up -d --build
OLIVIA_SENHA='...' docker compose exec -e OLIVIA_SENHA app python -m app.criar_usuario "Nome" email@exemplo.com admin
```

## Etapas
E0 fundação · E1 recebidos, clientes e migração · E2 ficha do edital · E3 visão geral, agenda, kanban e PDF ·
E4 investidores · E5 financeiro · E6 Pergunte à Olivia · E7 virada de domínio.
Referência funcional: `docs/PRD_Olivia_v1.md`.
