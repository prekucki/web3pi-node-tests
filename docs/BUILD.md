# Building Agent Binary with Embedded Arkiv Configuration

This document explains how to build a standalone agent binary with Arkiv configuration compiled in.

## Quick Start

1. **Set up environment variables:**
```bash
export ARKIV_PRIVATE_KEY="0x..."  # Your agent's private key
export ARKIV_ENTITY_EXPIRATION="86400"  # Optional: 24 hours default
```

2. **Build the binary:**
```bash
bun run build:agent
# or
npm run build:agent
```

3. **Run the compiled agent:**
```bash
./dist/web3pi-agent --config examples/agent.config.json --arkiv --once
```

## Environment Variables

### Required
- `ARKIV_PRIVATE_KEY` - Your agent's private key for Arkiv network
  - Get testnet funds: https://mendoza.hoodi.arkiv.network/faucet/

### Optional
- `ARKIV_ENTITY_EXPIRATION` - Entity expiration time in seconds (default: 86400)

## Build Process

The build script (`scripts/build-agent.ts`):

1. ✅ Validates required environment variables
2. 🔧 Creates compile-time constants using Bun's `--define` feature
3. 📦 Compiles `packages/agent/src/main.ts` into `dist/web3pi-agent`
4. 🔐 Embeds Arkiv configuration directly in the binary

## Configuration Priority

The agent uses this priority order for configuration:

1. **CLI arguments** (highest priority)
   ```bash
   ./dist/web3pi-agent --arkiv-private-key="0x..."
   ```

2. **Build-time configuration** (embedded in binary)
   ```bash
   ARKIV_PRIVATE_KEY=0x... npm run build:agent
   ```

3. **Runtime environment variables** (lowest priority)
   ```bash
   ARKIV_PRIVATE_KEY=0x... ./dist/web3pi-agent
   ```

## Usage Examples

### Basic Usage
```bash
# Run once with embedded config
./dist/web3pi-agent --config examples/agent.config.json --arkiv --once

# Run continuously every 60 seconds
./dist/web3pi-agent --config examples/agent.config.json --arkiv --interval 60
```

### Override Compiled Configuration
```bash
# Override private key at runtime
./dist/web3pi-agent --config examples/agent.config.json --arkiv --arkiv-private-key="0x..." --once

# Override entity expiration
./dist/web3pi-agent --config examples/agent.config.json --arkiv --arkiv-expiration 3600 --once
```

### Without Arkiv (Traditional HTTP)
```bash
# Use HTTP aggregator (ignores embedded Arkiv config)
./dist/web3pi-agent --config examples/agent.config.json --aggregator http://localhost:8080 --once
```

## Security Considerations

⚠️ **Important Security Notes:**

1. **Private Key Embedding**: The private key is compiled into the binary
   - Only use test private keys for distribution
   - Secure the binary file appropriately
   - Consider the security implications of embedded keys

2. **Key Management**: For production use, consider:
   - Building binaries per deployment environment
   - Using hardware security modules (HSMs)
   - Implementing runtime key loading from secure sources

3. **Distribution**: When distributing binaries:
   - Use secure channels
   - Verify binary integrity
   - Document which keys are embedded

## Build Scripts

| Script | Description |
|--------|-------------|
| `npm run build:agent` | Build agent binary with current environment |
| `npm run build:agent:clean` | Clean build artifacts |

## File Structure

```
├── dist/
│   └── web3pi-agent          # Compiled binary
├── scripts/
│   └── build-agent.ts        # Build script
├── src/
│   ├── agent/
│   │   └── main.ts          # Standalone agent entry point
│   └── config/
│       └── arkiv-build.ts   # Build-time configuration
├── .env.agent.example       # Environment template
└── BUILD.md                 # This file
```

## Troubleshooting

### Build Fails
```bash
❌ ARKIV_PRIVATE_KEY is required for building agent binary
```
**Solution**: Set the `ARKIV_PRIVATE_KEY` environment variable

### Invalid Private Key
```bash
❌ ARKIV_PRIVATE_KEY appears to be invalid (too short)
```
**Solution**: Ensure the private key is a valid 64-character hex string starting with `0x`

### Binary Won't Run
**Solution**: Ensure the binary has execute permissions:
```bash
chmod +x dist/web3pi-agent
```

### Missing Configuration
If the binary runs but can't find Arkiv configuration:
1. Check that `--arkiv` flag is used
2. Verify the build included the private key
3. Try overriding with CLI arguments

## Development

To modify the build process:

1. Edit `scripts/build-agent.ts` for build logic
2. Edit `packages/agent/src/config/arkiv-build.ts` for configuration handling
3. Edit `packages/agent/src/main.ts` for the entry point

The build system uses Bun's native compilation features with the `--define` flag to inject compile-time constants.
