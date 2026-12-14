"""Deployment safety and real Anvil/dashboard manifest integration."""

import importlib.util
import json
import shutil
import subprocess
from pathlib import Path
from unittest.mock import Mock

import pytest

from catchain_chain import deploy as deployment
from catchain_chain.system import CHAIN_DIR, ROOT, Weights, load_weights


def role_data(accts):
    return {
        "manager": accts[1].address,
        "buffer": accts[10].address,
        "certifiers": [accts[2].address, accts[3].address],
        "entities": [accts[5].address, accts[6].address],
        "affiliations": [{"certifier": accts[3].address, "entity": accts[5].address}],
    }


@pytest.fixture
def config(tmp_path, accts, monkeypatch):
    monkeypatch.setattr(deployment, "CHAIN_DIR", tmp_path)
    path = tmp_path / "roles.json"
    path.write_text(json.dumps(role_data(accts)), encoding="utf-8")
    return path


@pytest.mark.parametrize("mutation", [
    lambda r: r.update(manager="0x0"),
    lambda r: r.update(buffer="0x" + "0" * 40),
    lambda r: r.update(entities=[]),
    lambda r: r.update(certifiers=r["certifiers"] * 2),
    lambda r: r.update(manager=r["buffer"]),
    lambda r: r.update(certifiers=[f"0x{i:040x}" for i in range(1, 18)]),
    lambda r: r.update(privateKey="forbidden"),
    lambda r: r["affiliations"][0].update(entity=r["buffer"]),
    lambda r: r.update(affiliations=r["affiliations"] * 2),
])
def test_invalid_roles_fail_before_connection(config, mutation):
    roles = json.loads(config.read_text())
    mutation(roles)
    config.write_text(json.dumps(roles))
    with pytest.raises(deployment.DeploymentError):
        deployment.load_roles(config)


def test_entity_needs_an_independent_certifier(config):
    roles = json.loads(config.read_text())
    roles["certifiers"] = [roles["affiliations"][0]["certifier"]]
    roles["entities"] = [roles["affiliations"][0]["entity"]]
    config.write_text(json.dumps(roles))
    with pytest.raises(deployment.DeploymentError, match="No eligible certifier"):
        deployment.load_roles(config)


def test_address_checks_mixed_case_before_normalizing():
    valid = "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed"
    assert deployment.address(valid.lower()) == deployment.address(valid) == valid
    with pytest.raises(deployment.DeploymentError, match="checksum"):
        deployment.address(valid.replace("5aA", "5AA"))


@pytest.mark.parametrize("weights", [
    Weights([2000] * 4, [2000] * 5, 5000, 5000),
    Weights([2000] * 5, [2000] * 5, 5000, 4999),
    Weights([12000, -2000, 0, 0, 0], [2000] * 5, 5000, 5000),
    Weights([2000.0] * 5, [2000] * 5, 5000, 5000),
])
def test_invalid_weights(weights):
    with pytest.raises(deployment.DeploymentError, match="Weights"):
        deployment.validate_weights(weights)


def test_sepolia_requires_encrypted_alias_and_rejects_test_addresses(accts):
    from ape_accounts.accounts import KeyfileAccount

    roles = role_data(accts)
    with pytest.raises(deployment.DeploymentError, match="encrypted"):
        deployment.check_target(deployment.SEPOLIA, False, accts[0], roles, set())
    signer = Mock(spec=KeyfileAccount, address=accts[0].address)
    with pytest.raises(deployment.DeploymentError, match="test accounts"):
        deployment.check_target(deployment.SEPOLIA, False, signer, roles, {accts[0].address})


def test_wrong_chain_is_rejected_before_sending(accts):
    for local, wrong in ((False, 1), (False, 31337), (True, 11155111)):
        with pytest.raises(deployment.DeploymentError, match="Wrong RPC chain"):
            deployment.check_target(wrong, local, accts[0], role_data(accts), set())


@pytest.mark.parametrize("existing", ["manifest", "journal"])
def test_existing_deployment_protected(tmp_path, existing):
    manifest, journal = tmp_path / "11155111.json", tmp_path / ".runs" / "11155111.json"
    target = manifest if existing == "manifest" else journal
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text("existing user evidence")
    with pytest.raises(deployment.DeploymentError, match="already exists"):
        deployment.ensure_unused(manifest, journal)
    assert target.read_text() == "existing user evidence"


def test_journal_persists_intent_before_uncertain_submission(tmp_path, accts):
    path = tmp_path / "journal.json"
    journal = deployment.Journal(path, {"transactions": [], "contracts": {}})

    def uncertain(*args, **kwargs):
        pending = json.loads(path.read_text())["transactions"][0]
        assert pending["status"] == "pending"
        assert pending["nonce"] == accts[0].nonce
        assert deployment.address(pending["expectedAddress"])
        raise ConnectionError("uncertain submission")

    with pytest.raises(ConnectionError):
        journal.send("deploy:CredibilityIndex", uncertain, sender=accts[0])
    assert "transactionHash" not in json.loads(path.read_text())["transactions"][0]


def test_partial_failure_keeps_receipts_and_refuses_retry(project, accounts, accts, tmp_path, monkeypatch):
    provider = accounts.provider
    manifest, journal_path = tmp_path / "31337.json", tmp_path / ".runs" / "31337.json"
    original = deployment.Journal.send

    def fail_after_two(self, name, function, *args, **kwargs):
        if name == "deploy:Registry":
            raise ConnectionError("https://example.invalid/secret-rpc-key")
        return original(self, name, function, *args, **kwargs)

    monkeypatch.setattr(deployment.Journal, "send", fail_after_two)
    with pytest.raises(ConnectionError):
        deployment.deploy(project, provider, accts[0], role_data(accts), load_weights(), manifest, journal_path, {})
    evidence = json.loads(journal_path.read_text())
    assert evidence["status"] == "interrupted"
    assert len(evidence["transactions"]) == 2
    assert all(t["transactionHash"] and t["blockNumber"] for t in evidence["transactions"])
    assert "secret-rpc-key" not in journal_path.read_text()
    assert not manifest.exists()
    with pytest.raises(deployment.DeploymentError, match="already exists"):
        deployment.deploy(project, provider, accts[0], role_data(accts), load_weights(), manifest, journal_path, {})


def test_cli_preflight_and_broadcast_real_anvil(config, accounts, project, accts, tmp_path, monkeypatch, capsys):
    """Call the same CLI entry point, then consume sync_abi output in the actual dashboard parser."""
    chain_dir = tmp_path / "chain"
    shutil.copytree(CHAIN_DIR / "contracts", chain_dir / "contracts")
    shutil.copy2(CHAIN_DIR / "ape-config.yaml", chain_dir / "ape-config.yaml")
    monkeypatch.setattr(deployment, "CHAIN_DIR", chain_dir)
    args = ["--config", str(config), "--local", "--rpc", accounts.provider.uri]
    monkeypatch.chdir(ROOT)
    manifest_path = chain_dir / "deployments" / "31337.json"
    journal_path = chain_dir / "deployments" / ".runs" / "31337.json"
    start_block = accounts.provider.get_block("latest").number
    assert deployment.main(args) == 0
    assert "No transactions sent" in capsys.readouterr().out
    assert accounts.provider.get_block("latest").number == start_block
    assert not manifest_path.exists() and not journal_path.exists()
    assert deployment.main([*args, "--min-balance-wei", str(10**40), "--broadcast"]) == 1
    assert not journal_path.exists()
    with monkeypatch.context() as patch:
        patch.setattr(type(accounts.provider.web3.eth), "chain_id", property(lambda _: 1))
        assert deployment.main([*args, "--broadcast"]) == 1
        assert "Wrong RPC chain ID 1" in capsys.readouterr().out
    with monkeypatch.context() as patch:
        patch.setattr(type(accounts.provider), "base_fee", property(lambda _: 20 * 10**9))
        assert deployment.main([*args, "--broadcast"]) == 1
        assert "exceeds" in capsys.readouterr().out
    with monkeypatch.context() as patch:
        patch.setattr(type(accounts.provider), "get_nonce", lambda self, account, block_id=None: 1 if block_id == "pending" else 0)
        assert deployment.main([*args, "--broadcast"]) == 1
        assert "pending transactions" in capsys.readouterr().out
    assert not journal_path.exists()
    assert accounts.provider.get_block("latest").number == start_block
    assert deployment.main([*args, "--broadcast"]) == 0
    manifest = json.loads(manifest_path.read_text())
    evidence = json.loads(journal_path.read_text())
    assert set(manifest) == {"chainId", "registry", "carbonCredit", "credibilityIndex", "deployBlock"}
    assert manifest["chainId"] == 31337
    assert manifest["deployBlock"] == evidence["transactions"][0]["blockNumber"]
    assert evidence["status"] == "verified"
    assert len(evidence["transactions"]) == 16
    assert all(t["status"] == "confirmed" for t in evidence["transactions"])
    assert all(t["expectedAddress"] == t["address"] for t in evidence["transactions"][:3])
    previous = manifest_path.read_bytes()
    assert deployment.main([*args, "--broadcast"]) == 1
    assert manifest_path.read_bytes() == previous

    spec = importlib.util.spec_from_file_location("sync_abi", ROOT / "packages/contracts/sync_abi.py")
    sync = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(sync)
    monkeypatch.setattr(sync, "CHAIN", chain_dir)
    monkeypatch.setattr(sync, "OUT", tmp_path / "generated")
    sync.main()
    node = shutil.which("node")
    assert node, "Node is required to prove dashboard consumption of the generated manifest"
    chains_url = (ROOT / "apps/web/src/lib/chain/chains.ts").as_uri()
    generated_url = (sync.OUT / "deployments.ts").as_uri()
    script = (
        f"import {{findDeployment}} from {json.dumps(chains_url)};"
        f"import {{rawDeployments}} from {json.dumps(generated_url)};"
        "const d=findDeployment(31337,rawDeployments);"
        f"if(!d || d.registry!=={json.dumps(manifest['registry'])} || d.deployBlock!=={manifest['deployBlock']}n) process.exit(1);"
        "console.log('dashboard accepted synced Anvil deployment');"
    )
    result = subprocess.run(
        [node, "--import", "./src/lib/chain/test/register.mjs", "--input-type=module", "-e", script],
        cwd=ROOT / "apps/web", capture_output=True, text=True,
    )
    assert result.returncode == 0, result.stdout + result.stderr

    ci = project.CredibilityIndex.at(manifest["credibilityIndex"])
    credit = project.CarbonCredit.at(manifest["carbonCredit"])
    registry = project.Registry.at(manifest["registry"])
    # Real readback must catch operator/state drift before a manifest can be published.
    ci.setWeights([2000] * 5, [2000] * 5, 5000, 5000, sender=accts[0])
    with pytest.raises(deployment.DeploymentError, match="weights"):
        deployment.verify_system(accounts.provider, ci, credit, registry, accts[0], role_data(accts), load_weights())
    w = load_weights()
    ci.setWeights(w.obj, w.subj, w.alpha, w.beta, sender=accts[0])
    registry.revokeRole(registry.MANAGER_ROLE(), accts[1], sender=accts[0])
    with pytest.raises(deployment.DeploymentError, match="manager"):
        deployment.verify_system(accounts.provider, ci, credit, registry, accts[0], role_data(accts), w)


def test_invalid_rpc_and_missing_alias(config, monkeypatch, capsys):
    monkeypatch.delenv("SEPOLIA_ACCOUNT_ALIAS", raising=False)
    assert deployment.main(["--config", str(config), "--local", "--rpc", "https://sepolia.example", "--broadcast"]) == 1
    assert "loopback" in capsys.readouterr().out
    assert deployment.main(["--config", str(config), "--broadcast"]) == 1
    assert "encrypted Ape alias" in capsys.readouterr().out


def test_missing_rpc_credentials_and_host_override(config, monkeypatch, capsys):
    monkeypatch.delenv("ALCHEMY_API_KEY", raising=False)
    monkeypatch.delenv("WEB3_ALCHEMY_API_KEY", raising=False)
    assert deployment.main(["--config", str(config), "--account", "unused-alias", "--broadcast"]) == 1
    assert "ALCHEMY_API_KEY" in capsys.readouterr().out
    monkeypatch.setenv("APE_FOUNDRY_HOST", "https://remote.example")
    assert deployment.main(["--config", str(config), "--local", "--broadcast"]) == 1
    assert "overrides" in capsys.readouterr().out


def test_verification_failure_does_not_publish_manifest(project, accounts, accts, tmp_path, monkeypatch):
    def bad_wiring(*args):
        raise deployment.DeploymentError("Post-deployment verification failed: minter")

    monkeypatch.setattr(deployment, "verify_system", bad_wiring)
    manifest, journal = tmp_path / "31337.json", tmp_path / ".runs" / "31337.json"
    with pytest.raises(deployment.DeploymentError, match="minter"):
        deployment.deploy(project, accounts.provider, accts[0], role_data(accts), load_weights(), manifest, journal, {})
    assert not manifest.exists()
    assert json.loads(journal.read_text())["status"] == "interrupted"
