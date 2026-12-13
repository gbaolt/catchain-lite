# pragma version ~=0.4.3
"""
@title CarbonCredit
@notice ERC-1155 credits (token id = project id) built on snekmate's erc1155.
        The buffer account is fixed at deployment and can never move or
        retire its tokens. Only the Registry (minter) can mint and burn.
"""

from snekmate.auth import ownable
from snekmate.tokens import erc1155

initializes: ownable
initializes: erc1155[ownable := ownable]

exports: (
    erc1155.balanceOf,
    erc1155.balanceOfBatch,
    erc1155.isApprovedForAll,
    erc1155.setApprovalForAll,
    erc1155.total_supply,
    erc1155.supportsInterface,
    erc1155.uri,
    erc1155.exists,
)

event Retired:
    account: indexed(address)
    id: indexed(uint256)
    amount: uint256
    year: uint256
    claim_hash: bytes32

BUFFER: public(immutable(address))
deployer: immutable(address)
minter: public(address)
next_serial: public(uint256)
retired_for: public(HashMap[address, HashMap[uint256, uint256]])
minted: public(HashMap[uint256, uint256])
retired: public(HashMap[uint256, uint256])
revoked: public(HashMap[uint256, uint256])


@deploy
def __init__(buffer_: address):
    ownable.__init__()
    erc1155.__init__("")
    BUFFER = buffer_
    deployer = msg.sender
    self.next_serial = 1


@external
def setMinter(minter_: address):
    assert msg.sender == deployer, "access denied"
    assert self.minter == empty(address), "minter set"
    self.minter = minter_


@external
@view
def buffer() -> address:
    return BUFFER


@external
def safeTransferFrom(owner: address, to: address, id: uint256, amount: uint256, data: Bytes[1_024]):
    assert owner != BUFFER, "buffer locked"
    assert owner == msg.sender or erc1155.isApprovedForAll[owner][msg.sender], "erc1155: caller is not token owner or approved"
    assert erc1155.balanceOf[owner][id] >= amount, "insufficient balance"
    erc1155._safe_transfer_from(owner, to, id, amount, data)


@external
def safeBatchTransferFrom(
    owner: address,
    to: address,
    ids: DynArray[uint256, 128],
    amounts: DynArray[uint256, 128],
    data: Bytes[1_024],
):
    assert owner != BUFFER, "buffer locked"
    assert owner == msg.sender or erc1155.isApprovedForAll[owner][msg.sender], "erc1155: caller is not token owner or approved"
    erc1155._safe_batch_transfer_from(owner, to, ids, amounts, data)


@external
@nonreentrant
def retire(id: uint256, amount: uint256, year: uint256, claim_hash: bytes32):
    assert msg.sender != BUFFER, "buffer locked"
    assert amount > 0, "zero amount"
    assert erc1155.balanceOf[msg.sender][id] >= amount, "insufficient balance"
    erc1155._burn(msg.sender, id, amount)
    self.retired_for[msg.sender][year] += amount
    self.retired[id] += amount
    log Retired(account=msg.sender, id=id, amount=amount, year=year, claim_hash=claim_hash)


@external
def mintIssuance(entity: address, id: uint256, reward: uint256, buffer_amount: uint256) -> uint256:
    """
    @notice Mints `reward` to the entity and `buffer_amount` to the buffer.
            Returns the first serial number of the issued block.
    """
    assert msg.sender == self.minter, "access denied"
    serial: uint256 = self.next_serial
    self.next_serial = serial + reward + buffer_amount
    self.minted[id] += reward + buffer_amount
    if buffer_amount > 0:
        erc1155._safe_mint(BUFFER, id, buffer_amount, b"")
    if reward > 0:
        erc1155._safe_mint(entity, id, reward, b"")
    return serial


@external
def burnForRevoke(entity: address, id: uint256, from_entity: uint256, from_buffer: uint256):
    assert msg.sender == self.minter, "access denied"
    if from_entity > 0:
        erc1155._burn(entity, id, from_entity)
    if from_buffer > 0:
        erc1155._burn(BUFFER, id, from_buffer)
    self.revoked[id] += from_entity + from_buffer
