# pragma version ~=0.4.3
"""
@title CredibilityIndex
@notice Holds the AHP weights and alpha/beta in basis points (10,000 = 1.0),
        packed into one storage slot at 16 bits each (I2), and computes the
        credibility index with a single floor division.
        Slots k = 0..4 objective weights, k = 5..9 subjective weights,
        k = 10 alpha, k = 11 beta.
"""

SCALE: constant(uint256) = 10_000
MASK16: constant(uint256) = 65_535

event WeightsSet:
    packed: uint256

event WeightsLocked:
    registry: address

manager: public(immutable(address))
registry: public(address)
weights_packed: public(uint256)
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
    packed: uint256 = 0
    for i: uint256 in range(5):
        packed |= obj[i] << (16 * i)
        packed |= subj[i] << (16 * (i + 5))
    packed |= alpha << 160
    packed |= beta << 176
    self.weights_packed = packed
    log WeightsSet(packed=packed)


@external
def lock():
    assert msg.sender == self.registry, "access denied"
    if not self.locked:
        self.locked = True
        log WeightsLocked(registry=msg.sender)


@internal
@pure
def _ci(w: uint256, c: uint256) -> uint256:
    o: uint256 = 0
    s: uint256 = 0
    for i: uint256 in range(5):
        o += ((w >> (16 * i)) & MASK16) * ((c >> (16 * i)) & MASK16)
        s += ((w >> (16 * (i + 5))) & MASK16) * ((c >> (16 * (i + 5))) & MASK16)
    alpha: uint256 = (w >> 160) & MASK16
    beta: uint256 = (w >> 176) & MASK16
    return (alpha * o + beta * s) // (SCALE * SCALE)


@external
@view
def computeCI(criteria_packed: uint256) -> uint256:
    """
    @notice CI = (alpha * O + beta * S) // 10^8 where O, S <= 10^8 and
            alpha, beta <= 10^4, so CI is in [0, 10,000] bps. Reverts before
            setWeights, so approveIssuance cannot lock all-zero weights.
    """
    w: uint256 = self.weights_packed
    assert w != 0, "weights not set"
    return self._ci(w, criteria_packed)


@external
@view
def previewIssuance(criteria: uint256[10], base: uint256) -> (uint256, uint256, uint256):
    """
    @notice Read-only helper for T1-03: packs 10 criteria, returns (CI, reward, buffer).
    """
    packed: uint256 = 0
    for i: uint256 in range(10):
        assert criteria[i] <= SCALE, "score > 10000"
        packed |= criteria[i] << (16 * i)
    w: uint256 = self.weights_packed
    assert w != 0, "weights not set"
    ci: uint256 = self._ci(w, packed)
    reward: uint256 = base * ci // SCALE
    return ci, reward, base - reward


@external
@view
def weightsOf() -> uint256[12]:
    out: uint256[12] = empty(uint256[12])
    w: uint256 = self.weights_packed
    for i: uint256 in range(12):
        out[i] = (w >> (16 * i)) & MASK16
    return out
