// Node 24 runs the same TypeScript modules as Nitro. Resolve the extensionless
// relative application imports only, leaving installed packages to Node.
import { registerHooks } from 'node:module'
import { extname } from 'node:path'

registerHooks({
  resolve(specifier, context, resolve) {
    const app = context.parentURL?.endsWith('.ts') && !context.parentURL.includes('node_modules')
    return resolve(
      app && specifier.startsWith('.') && !extname(specifier) ? specifier + '.ts' : specifier,
      context
    )
  },
})
