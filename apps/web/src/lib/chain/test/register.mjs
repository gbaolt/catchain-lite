// Lets `node --test` load the extensionless relative imports that the Next
// bundler accepts: a missing relative module is retried with ".ts".
// Run from apps/web: node --import ./src/lib/chain/test/register.mjs --test "src/lib/chain/**/*.test.ts"
import { registerHooks } from "node:module"

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context)
    } catch (error) {
      const relative = specifier.startsWith("./") || specifier.startsWith("../")
      if (!relative || error?.code !== "ERR_MODULE_NOT_FOUND") throw error
      return nextResolve(`${specifier}.ts`, context)
    }
  },
})
