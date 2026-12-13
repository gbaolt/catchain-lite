# pragma version ~=0.4.3
"""
@title Registry
@notice Project life cycle of CATchain-Lite: goals, projects, deterministic
        certifier rotation with a conflict-of-interest skip (I3), attested
        verification with on-chain objective criteria (I1), issuance through
        CredibilityIndex and CarbonCredit (I2), retirement-backed
        certification and revocation.
"""

from snekmate.auth import access_control

initializes: access_control

exports: (
    access_control.hasRole,
    access_control.getRoleAdmin,
    access_control.revokeRole,
    access_control.renounceRole,
    access_control.supportsInterface,
    access_control.DEFAULT_ADMIN_ROLE,
)


interface ICredibilityIndex:
    def computeCI(criteria_packed: uint256) -> uint256: view
    def lock(): nonpayable


interface ICarbonCredit:
    def mintIssuance(entity: address, id: uint256, reward: uint256, buffer_amount: uint256) -> uint256: nonpayable
    def burnForRevoke(entity: address, id: uint256, from_entity: uint256, from_buffer: uint256): nonpayable
    def balanceOf(owner: address, id: uint256) -> uint256: view
    def retired_for(account: address, year: uint256) -> uint256: view
    def buffer() -> address: view


MANAGER_ROLE: public(constant(bytes32)) = keccak256("MANAGER_ROLE")
CERTIFIER_ROLE: public(constant(bytes32)) = keccak256("CERTIFIER_ROLE")
ENTITY_ROLE: public(constant(bytes32)) = keccak256("ENTITY_ROLE")

SCALE: constant(uint256) = 10_000
MAX_CERT: constant(uint256) = 16
SECONDS_PER_YEAR: constant(uint256) = 31_556_952

# Project states
STATE_NONE: constant(uint8) = 0
REGISTERED: constant(uint8) = 1
ASSIGNED: constant(uint8) = 2
VALIDATED: constant(uint8) = 3
REJECTED: constant(uint8) = 4
REPORTED: constant(uint8) = 5
VERIFIED: constant(uint8) = 6
ISSUED: constant(uint8) = 7
REVOKED: constant(uint8) = 8


struct Goal:
    target_t: uint256
    doc_hash: bytes32
    published_at: uint256


struct Project:
    entity: address
    certifier: address
    state: uint8
    year: uint256
    expected_t: uint256
    due_date: uint256
    pdd_hash: bytes32
    v_hash: bytes32
    r_hash: bytes32
    on_time: bool
    disclosed: uint256
    baseline_t: uint256
    verified_t: uint256
    criteria_packed: uint256
    ci_bps: uint256
    reward: uint256


struct Stats:
    reports: uint256
    on_time: uint256
    verified: uint256
    met: uint256


event CertifierAdded:
    certifier: indexed(address)

event AffiliationSet:
    certifier: indexed(address)
    entity: indexed(address)
    affiliated: bool

event GoalPublished:
    entity: indexed(address)
    year: indexed(uint256)
    target_t: uint256
    doc_hash: bytes32

event ProjectRegistered:
    id: indexed(uint256)
    entity: indexed(address)
    year: uint256
    expected_t: uint256
    pdd_hash: bytes32

event CertifierAssigned:
    id: indexed(uint256)
    certifier: indexed(address)

event ProjectValidated:
    id: indexed(uint256)
    ok: bool
    v_hash: bytes32

event MonitoringReported:
    id: indexed(uint256)
    on_time: bool
    disclosed: uint256
    r_hash: bytes32

event Verified:
    id: indexed(uint256)
    certifier: indexed(address)
    verified_t: uint256
    criteria_packed: uint256
    v_hash: bytes32

event CreditsIssued:
    id: indexed(uint256)
    entity: indexed(address)
    ci_bps: uint256
    reward: uint256
    buffer: uint256
    serial_start: uint256

event Certified:
    entity: indexed(address)
    year: indexed(uint256)
    gap: uint256
    retired: uint256

event Revoked:
    id: indexed(uint256)
    burned: uint256
    from_buffer: uint256
    reason: bytes32


ci: public(immutable(ICredibilityIndex))
credit: public(immutable(ICarbonCredit))

certs: public(DynArray[address, MAX_CERT])
ptr: public(uint256)
affiliated: public(HashMap[address, HashMap[address, bool]])
goals: public(HashMap[address, HashMap[uint256, Goal]])
projects: public(HashMap[uint256, Project])
stats: public(HashMap[address, Stats])
annual: public(HashMap[address, HashMap[uint256, uint256]])
certified: public(HashMap[address, HashMap[uint256, bool]])
next_id: public(uint256)


@deploy
def __init__(ci_: address, credit_: address):
    access_control.__init__()
    ci = ICredibilityIndex(ci_)
    credit = ICarbonCredit(credit_)
    self.next_id = 1


# ---------------------------------------------------------------- roles


@external
def grantRole(role: bytes32, account: address):
    assert access_control.hasRole[access_control.getRoleAdmin[role]][msg.sender], "access denied"
    access_control._grant_role(role, account)


@external
@nonreentrant
def addCertifier(c: address):
    assert access_control.hasRole[MANAGER_ROLE][msg.sender], "access denied"
    assert access_control.hasRole[CERTIFIER_ROLE][c], "not certifier"
    assert c not in self.certs, "already added"
    self.certs.append(c)
    log CertifierAdded(certifier=c)


@external
@nonreentrant
def setAffiliation(c: address, entity: address, status: bool):
    assert access_control.hasRole[MANAGER_ROLE][msg.sender], "access denied"
    assert access_control.hasRole[CERTIFIER_ROLE][c], "not certifier"
    self.affiliated[c][entity] = status
    log AffiliationSet(certifier=c, entity=entity, affiliated=status)


@external
@view
def getCertifiers() -> DynArray[address, MAX_CERT]:
    return self.certs


# ---------------------------------------------------------------- goals


@external
@nonreentrant
def publishGoal(year: uint256, target_t: uint256, doc_hash: bytes32):
    assert access_control.hasRole[ENTITY_ROLE][msg.sender], "not entity"
    assert target_t > 0, "zero target"
    assert doc_hash != empty(bytes32), "empty hash"
    assert year > 1970 + block.timestamp // SECONDS_PER_YEAR, "past year"
    assert self.goals[msg.sender][year].published_at == 0, "goal exists"
    self.goals[msg.sender][year] = Goal(target_t=target_t, doc_hash=doc_hash, published_at=block.timestamp)
    log GoalPublished(entity=msg.sender, year=year, target_t=target_t, doc_hash=doc_hash)


# ---------------------------------------------------------------- projects


@external
@nonreentrant
def registerProject(year: uint256, expected_t: uint256, due_date: uint256, pdd_hash: bytes32) -> uint256:
    assert access_control.hasRole[ENTITY_ROLE][msg.sender], "not entity"
    assert self.goals[msg.sender][year].published_at != 0, "no goal"
    assert expected_t > 0, "zero amount"
    assert due_date > block.timestamp, "past due date"
    assert pdd_hash != empty(bytes32), "empty hash"
    id: uint256 = self.next_id
    self.next_id = id + 1
    p: Project = empty(Project)
    p.entity = msg.sender
    p.state = REGISTERED
    p.year = year
    p.expected_t = expected_t
    p.due_date = due_date
    p.pdd_hash = pdd_hash
    self.projects[id] = p
    log ProjectRegistered(id=id, entity=msg.sender, year=year, expected_t=expected_t, pdd_hash=pdd_hash)
    return id


@external
@nonreentrant
def assignCertifier(id: uint256):
    assert access_control.hasRole[MANAGER_ROLE][msg.sender], "access denied"
    st: uint8 = self.projects[id].state
    if st != REGISTERED:
        # Reassignment: only an open project whose certifier lost its role.
        assert st == ASSIGNED or st == VALIDATED or st == REPORTED, "bad state"
        assert not access_control.hasRole[CERTIFIER_ROLE][self.projects[id].certifier], "bad state"
    entity: address = self.projects[id].entity
    n: uint256 = len(self.certs)
    start: uint256 = self.ptr
    for k: uint256 in range(n, bound=MAX_CERT):
        c: address = self.certs[(start + k) % n]
        # Skip the entity, affiliated certifiers and keys whose role was revoked.
        if c != entity and not self.affiliated[c][entity] and access_control.hasRole[CERTIFIER_ROLE][c]:
            self.projects[id].certifier = c
            if st == REGISTERED:
                self.projects[id].state = ASSIGNED
            self.ptr = (start + k + 1) % n
            log CertifierAssigned(id=id, certifier=c)
            return
    raise "no eligible certifier"


@external
@nonreentrant
def validate(id: uint256, ok: bool, v_hash: bytes32):
    assert self.projects[id].state == ASSIGNED, "bad state"
    assert msg.sender == self.projects[id].certifier, "not certifier"
    assert access_control.hasRole[CERTIFIER_ROLE][msg.sender], "role revoked"
    self.projects[id].v_hash = v_hash
    if ok:
        self.projects[id].state = VALIDATED
    else:
        self.projects[id].state = REJECTED
    log ProjectValidated(id=id, ok=ok, v_hash=v_hash)


@internal
@pure
def _popcount6(mask: uint256) -> uint256:
    count: uint256 = 0
    for i: uint256 in range(6):
        count += (mask >> i) & 1
    return count


@external
@nonreentrant
def submitMonitoringReport(id: uint256, r_hash: bytes32, mask: uint256):
    assert self.projects[id].state == VALIDATED, "bad state"
    entity: address = self.projects[id].entity
    assert msg.sender == entity, "not entity"
    assert mask < 64, "bad mask"
    on_time: bool = block.timestamp <= self.projects[id].due_date
    disclosed: uint256 = self._popcount6(mask)
    self.projects[id].r_hash = r_hash
    self.projects[id].on_time = on_time
    self.projects[id].disclosed = disclosed
    self.projects[id].state = REPORTED
    self.stats[entity].reports += 1
    if on_time:
        self.stats[entity].on_time += 1
    log MonitoringReported(id=id, on_time=on_time, disclosed=disclosed, r_hash=r_hash)


@external
@nonreentrant
def verifyProject(
    id: uint256,
    baseline_t: uint256,
    verified_t: uint256,
    annual_t: uint256,
    v_hash: bytes32,
    scores: uint256[5],
):
    assert self.projects[id].state == REPORTED, "bad state"
    assert msg.sender == self.projects[id].certifier, "not certifier"
    assert access_control.hasRole[CERTIFIER_ROLE][msg.sender], "role revoked"
    assert verified_t > 0 and verified_t <= baseline_t, "bad amount"
    for s: uint256 in scores:
        assert s <= SCALE, "score > 10000"

    entity: address = self.projects[id].entity
    year: uint256 = self.projects[id].year
    st: Stats = self.stats[entity]
    met: uint256 = 0
    if verified_t >= self.projects[id].expected_t:
        met = 1

    # Objective criteria (I1): CRR and COMP from the attested call,
    # TIME, FULF, TRAN from on-chain history.
    crr: uint256 = verified_t * SCALE // baseline_t
    tim: uint256 = st.on_time * SCALE // st.reports
    fulf: uint256 = (st.met + met) * SCALE // (st.verified + 1)
    comp: uint256 = 0
    if annual_t <= self.goals[entity][year].target_t:
        comp = SCALE
    tran: uint256 = self.projects[id].disclosed * SCALE // 6

    packed: uint256 = crr | (tim << 16) | (fulf << 32) | (comp << 48) | (tran << 64)
    for j: uint256 in range(5):
        packed |= scores[j] << (16 * (j + 5))

    self.stats[entity].verified = st.verified + 1
    self.stats[entity].met = st.met + met
    self.annual[entity][year] = annual_t
    self.projects[id].baseline_t = baseline_t
    self.projects[id].verified_t = verified_t
    self.projects[id].v_hash = v_hash
    self.projects[id].criteria_packed = packed
    self.projects[id].state = VERIFIED
    log Verified(id=id, certifier=msg.sender, verified_t=verified_t, criteria_packed=packed, v_hash=v_hash)


# ---------------------------------------------------------------- issuance


@external
@nonreentrant
def approveIssuance(id: uint256):
    assert access_control.hasRole[MANAGER_ROLE][msg.sender], "access denied"
    assert self.projects[id].state == VERIFIED, "bad state"
    base: uint256 = self.projects[id].verified_t
    entity: address = self.projects[id].entity
    ci_bps: uint256 = staticcall ci.computeCI(self.projects[id].criteria_packed)
    reward: uint256 = base * ci_bps // SCALE
    buffer_amount: uint256 = base - reward
    # Effects before interactions.
    self.projects[id].state = ISSUED
    self.projects[id].ci_bps = ci_bps
    self.projects[id].reward = reward
    extcall ci.lock()
    serial: uint256 = extcall credit.mintIssuance(entity, id, reward, buffer_amount)
    log CreditsIssued(id=id, entity=entity, ci_bps=ci_bps, reward=reward, buffer=buffer_amount, serial_start=serial)


@external
@nonreentrant
def certify(year: uint256):
    assert access_control.hasRole[ENTITY_ROLE][msg.sender], "not entity"
    assert not self.certified[msg.sender][year], "already certified"
    goal: Goal = self.goals[msg.sender][year]
    annual_t: uint256 = self.annual[msg.sender][year]
    assert goal.published_at != 0 and annual_t > 0, "no goal"
    gap: uint256 = 0
    if annual_t > goal.target_t:
        gap = annual_t - goal.target_t
    retired: uint256 = staticcall credit.retired_for(msg.sender, year)
    assert retired >= gap, "gap not covered"
    self.certified[msg.sender][year] = True
    log Certified(entity=msg.sender, year=year, gap=gap, retired=retired)


@external
@nonreentrant
def revoke(id: uint256, reason: bytes32):
    assert access_control.hasRole[MANAGER_ROLE][msg.sender], "access denied"
    state: uint8 = self.projects[id].state
    assert state == VERIFIED or state == ISSUED, "bad state"
    self.projects[id].state = REVOKED
    burned: uint256 = 0
    from_buffer: uint256 = 0
    if state == ISSUED:
        entity: address = self.projects[id].entity
        reward: uint256 = self.projects[id].reward
        bal: uint256 = staticcall credit.balanceOf(entity, id)
        burned = min(bal, reward)
        shortfall: uint256 = reward - burned
        buf: uint256 = staticcall credit.balanceOf(staticcall credit.buffer(), id)
        from_buffer = min(shortfall, buf)
        extcall credit.burnForRevoke(entity, id, burned, from_buffer)
    log Revoked(id=id, burned=burned, from_buffer=from_buffer, reason=reason)
