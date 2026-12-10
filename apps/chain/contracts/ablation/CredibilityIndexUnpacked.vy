# pragma version ~=0.4.3
"""
@title CredibilityIndexUnpacked (T2-03 storage ablation)
@notice Same interface and arithmetic as CredibilityIndex, but the 12 weights
        live in 12 separate storage slots instead of one packed slot.
"""

SCALE: constant(uint256) = 10_000
MASK16: constant(uint256) = 65_535

event WeightsSet:
    packed: uint256

event WeightsLocked:
    registry: address

manager: public(immutable(address))
registry: public(address)
w: public(uint256[12])
locked: public(bool)


@deploy
def __init__(manager_: address):
    manager = manager_


@external
def setRegistry(registry_: address):
    assert msg.sender == manager, "access denied"
    assert self.registry == empty(address), "registry set"
    self.registry = registry_


@external
@nonreentrant
def setWeights(obj: uint256[5], subj: uint256[5], alpha: uint256, beta: uint256):
    assert msg.sender == manager, "access denied"
    assert not self.locked, "weights locked"
    obj_sum: uint256 = 0
    subj_sum: uint256 = 0
    for i: uint256 in range(5):
        obj_sum += obj[i]
        subj_sum += subj[i]
    assert obj_sum == SCALE and subj_sum == SCALE and alpha + beta == SCALE, "bad weights"
    for i: uint256 in range(5):
        self.w[i] = obj[i]
        self.w[i + 5] = subj[i]
    self.w[10] = alpha
    self.w[11] = beta
    log WeightsSet(packed=0)


@external
def lock():
    assert msg.sender == self.registry, "access denied"
    if not self.locked:
        self.locked = True
        log WeightsLocked(registry=msg.sender)


@external
@view
def computeCI(criteria_packed: uint256) -> uint256:
    o: uint256 = 0
    s: uint256 = 0
    for i: uint256 in range(5):
        o += self.w[i] * ((criteria_packed >> (16 * i)) & MASK16)
        s += self.w[i + 5] * ((criteria_packed >> (16 * (i + 5))) & MASK16)
    alpha: uint256 = self.w[10]
    beta: uint256 = self.w[11]
    # Same guard as CredibilityIndex.computeCI; alpha + beta == SCALE once set.
    assert alpha + beta != 0, "weights not set"
    return (alpha * o + beta * s) // (SCALE * SCALE)


@external
@view
def weightsOf() -> uint256[12]:
    return self.w
