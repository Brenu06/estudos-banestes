# Importação do material da Elite Concurso (uso pessoal)

Scripts que extraem dos PDFs da Elite Concurso (apostila, questões comentadas e
simulados do Técnico Bancário) os arquivos `server/src/data/elite/apostila.json`
e `server/src/data/elite/questoes.json`.

O material é comercial. Os JSON só devem ser versionados em repositório **privado**.
Sem eles a plataforma funciona normalmente, apenas sem a apostila e esses simulados.

Requisitos: Python 3 com `pdfplumber` e o `pdftotext` (poppler-utils).

```bash
python3 tools/elite/elite_book.py "Bonus-2-Questoes-Comentadas.pdf" work/qc.json
python3 tools/elite/elite_book.py "Bonus-3-Simulados.pdf" work/sim.json
python3 tools/elite/apostila_md.py "Apostila-Tecnico-Bancario.pdf" work/apostila.json
```

`map_elite.py` liga as seções da apostila aos subtópicos do edital (tabela `MAP`)
e cada questão à seção correspondente; o passo final (geração dos JSON) está
descrito no histórico do projeto.
