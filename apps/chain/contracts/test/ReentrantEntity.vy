# pragma version ~=0.4.3
"""
@title ReentrantEntity (T4-11 test helper, never deployed outside tests)
@notice An entity that is a contract. Its ERC-1155 receive hook tries to call
        Registry.approveIssuance again and records whether the inner call
        succeeded. The hook still returns the magic value, so the outer mint
        only fails if the Registry itself blocks the re-entry.
"""

interface IRegistry:
    def publishGoal(year: uint256, target_t: uint256, doc_hash: bytes32): nonpayable
    def registerProject(year: uint256, expected_t: uint256, due_date: uint256, pdd_hash: bytes32) -> uint256: nonpayable
    def submitMonitoringReport(id: uint256, r_hash: bytes32, mask: uint256): nonpayable

registry: public(address)
target_id: public(uint256)
reentry_attempts: public(uint256)
reentry_succeeded: public(bool)
last_revert: public(Bytes[128])


@deploy
def __init__(registry_: address):
    self.registry = registry_


@external
def publishGoal(year: uint256, target_t: uint256, doc_hash: bytes32):
    extcall IRegistry(self.registry).publishGoal(year, target_t, doc_hash)


@external
def registerProject(year: uint256, expected_t: uint256, due_date: uint256, pdd_hash: bytes32) -> uint256:
    id: uint256 = extcall IRegistry(self.registry).registerProject(year, expected_t, due_date, pdd_hash)
    self.target_id = id
    return id


@external
def submitMonitoringReport(id: uint256, r_hash: bytes32, mask: uint256):
    extcall IRegistry(self.registry).submitMonitoringReport(id, r_hash, mask)


@external
def onERC1155Received(operator: address, owner: address, id: uint256, amount: uint256, data: Bytes[1_024]) -> bytes4:
    self.reentry_attempts += 1
    ok: bool = False
    resp: Bytes[128] = b""
    ok, resp = raw_call(
        self.registry,
        abi_encode(id, method_id=method_id("approveIssuance(uint256)")),
        max_outsize=128,
        revert_on_failure=False,
    )
    self.reentry_succeeded = ok
    self.last_revert = resp
    return method_id("onERC1155Received(address,address,uint256,uint256,bytes)", output_type=bytes4)
