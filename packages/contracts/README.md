# packages/contracts

Generated contract inputs for `apps/web`. Do not edit `src/` by hand.

```sh
uv run --package catchain-chain python packages/contracts/sync_abi.py
```

- `src/abi.ts`: const-asserted ABIs of Registry, CarbonCredit and CredibilityIndex, compiled with the pinned vyper 0.4.3.
- `src/deployments.ts`: raw entries copied from `apps/chain/deployments/<chainId>.json`. Each file has this shape:

```json
{ "chainId": 31337, "registry": "0x...", "carbonCredit": "0x...", "credibilityIndex": "0x...", "deployBlock": 0 }
```

`apps/web/src/lib/chain/chains.ts` validates every entry. A missing or malformed entry shows "Deployment unavailable". Never put keys or mnemonics here.

The directory has no `package.json`. `apps/web` imports it by relative path in `src/lib/chain/contracts.ts`, so the workspace lockfile stays unchanged.
