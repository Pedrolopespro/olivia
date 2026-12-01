-- Drive organizado por cliente (dez/2026): editais → CLIENTES → cliente → "17.12 - TCDF".
-- O robô informa o nome da pasta do cliente; a Olivia sugere o cliente cadastrado no vínculo.
alter table recebimentos add column if not exists cliente_pasta text;
