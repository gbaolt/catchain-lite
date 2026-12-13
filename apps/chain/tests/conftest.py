import pytest

from catchain_chain.system import ProjectSpec, deploy_system


@pytest.fixture(scope="session")
def accts(accounts):
    return list(accounts)[:11]


@pytest.fixture
def system(project, accts):
    return deploy_system(project, accts)


@pytest.fixture
def spec():
    """Week 4 worked example: CRR 8,498 bps (2,150 of 2,530 t), 5 of 6 disclosures."""
    return ProjectSpec(
        entity=6,
        year=2027,
        expected_t=2000,
        baseline_t=2530,
        verified_t=2150,
        annual_t=11_310_000,
        mask=0b111110,
        scores=[8000, 9000, 7500, 8500, 9000],
        label="worked",
    )
