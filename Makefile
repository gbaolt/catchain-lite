# Regenerate the results package.  make results   (tables, figures, manifest from results/raw)
#                                   make experiments (rerun every scenario, then make results)
# Needs uv, anvil on PATH, and PostgreSQL 16 on localhost:5432 (docker compose up -d) for experiments.
PY ?= uv run --all-packages python

results:
	$(PY) scripts/make_results.py

experiments:
	$(PY) scripts/make_results.py --run

tables:
	$(PY) scripts/results/tables.py

figures:
	$(PY) scripts/results/figures.py

.PHONY: results experiments tables figures
