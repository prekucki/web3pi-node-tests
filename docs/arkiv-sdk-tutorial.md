# Arkiv SDK Tutorial

This tutorial covers how to use the Arkiv SDK v0.4.4+ for TypeScript to build decentralized applications with entity-based data storage.

## Prerequisites

- Node.js 22.10.0+ or Bun 1.x (recommended)
- TypeScript 5+
- Basic understanding of blockchain concepts

## Installation

Install the required dependencies:

```bash
npm install @arkiv-network/sdk
# or
bun add @arkiv-network/sdk
```

## Configuration

### Environment Setup

Create a `.env` file in your project root:

```env
PRIVATE_KEY=your_test_private_key
RPC_URL=your_rpc_endpoint
WS_URL=your_websocket_endpoint
```

> **Note:** Bun automatically loads `.env` files. If you're running these samples under plain Node.js, add `import 'dotenv/config'` once at startup to mirror the same behaviour.

### TypeScript Configuration

Recommended `tsconfig.json` settings:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true
  }
}
```

## Core Concepts

### Entities

Entities are the fundamental data units in Arkiv. Each entity contains:

- **Payload**: The actual data content
- **Content Type**: MIME type describing the payload format
- **Attributes**: Key-value pairs for metadata and indexing
- **Expiration Time**: When the entity expires

### Client Types

- **walletClient**: For write operations (creating, updating entities)
- **publicClient**: For read operations (querying entities)

## Basic Usage

### Setting Up Clients

```typescript
import { createWalletClient, createPublicClient, http } from '@arkiv-network/sdk';
import { privateKeyToAccount } from '@arkiv-network/sdk/accounts';
import { mendoza } from '@arkiv-network/sdk/chains';

// Create a public client for reading data
const publicClient = createPublicClient({
  chain: mendoza, // Arkiv testnet
  transport: http(),
});

// Create a wallet client for writing data
const walletClient = createWalletClient({
  chain: mendoza,
  transport: http(),
  account: privateKeyToAccount(process.env.PRIVATE_KEY!),
});
```

### Creating Entities

```typescript
import { ExpirationTime, jsonToPayload } from '@arkiv-network/sdk/utils';

// Create a simple text entity
const { entityKey, txHash } = await walletClient.createEntity({
  payload: jsonToPayload({
    entity: {
      entityType: "greeting",
      entityId: "hello-world",
      entityContent: "Hello, Arkiv!",
    }
  }),
  contentType: 'application/json',
  attributes: [
    { key: 'type', value: 'greeting' },
    { key: 'author', value: 'tutorial' }
  ],
  expiresIn: ExpirationTime.fromHours(1) // 1 hour
});

console.log('Entity created with key:', entityKey);
console.log('Transaction hash:', txHash);
```

### Querying Entities

```typescript
import { eq } from '@arkiv-network/sdk/query';

// Query entities by attributes
const query = publicClient.buildQuery()
  .where(eq('type', 'greeting'))
  .where(eq('author', 'tutorial'))
  .withPayload(true)
  .withAttributes(true)
  .limit(10);

const results = await query.fetch();

console.log('Found entities:', results.entities);

// Pagination through results
if (results.hasNextPage()) {
  await results.next();
  console.log('Next page:', results.entities);
}
```

### Batch Operations

```typescript
// Create multiple entities in one transaction
await walletClient.mutateEntities({
  creates: [
    {
      payload: encoder.encode('First message'),
      contentType: 'text/plain',
      attributes: [{ key: 'order', value: '1' }],
      expiresIn: 3600
    },
    {
      payload: encoder.encode('Second message'),
      contentType: 'text/plain',
      attributes: [{ key: 'order', value: '2' }],
      expiresIn: 3600
    }
  ]
});
```

## Advanced Features

### Subscribing to Events

```typescript
// Subscribe to new entities with specific attributes
const subscription = publicClient.subscribeToEntities({
  where: [eq('type', 'message')]
});

subscription.on('entity', (entity) => {
  console.log('New message entity:', entity);
});

// Clean up subscription when done
// subscription.unsubscribe();
```

### Extending Entity Lifetimes

```typescript
// Extend an entity's expiration by 1 hour
await walletClient.extendEntity(entityKey, 3600);
```

### Working with JSON Data

```typescript
const jsonData = { message: 'Hello', timestamp: Date.now() };

const jsonEntityKey = await walletClient.createEntity({
  payload: encoder.encode(JSON.stringify(jsonData)),
  contentType: 'application/json',
  attributes: [
    { key: 'type', value: 'structured-data' },
    { key: 'format', value: 'json' }
  ],
  expiresIn: 7200
});
```

## Complete Example: Voting System

Here's a complete example implementing a simple voting system:

```typescript
import { createWalletClient, createPublicClient, eq } from 'arkiv-sdk';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

class VotingSystem {
  constructor(
    private walletClient: any,
    private publicClient: any
  ) {}

  async createProposal(description: string, durationMinutes: number) {
    const proposalKey = await this.walletClient.createEntity({
      payload: encoder.encode(description),
      contentType: 'text/plain',
      attributes: [
        { key: 'type', value: 'proposal' },
        { key: 'status', value: 'open' },
        { key: 'created', value: Date.now().toString() }
      ],
      expiresIn: durationMinutes * 60
    });

    console.log('Proposal created:', proposalKey);
    return proposalKey;
  }

  async castVote(proposalKey: string, vote: 'yes' | 'no', voter: string) {
    await this.walletClient.createEntity({
      payload: encoder.encode(vote),
      contentType: 'text/plain',
      attributes: [
        { key: 'type', value: 'vote' },
        { key: 'proposalKey', value: proposalKey },
        { key: 'voter', value: voter },
        { key: 'timestamp', value: Date.now().toString() }
      ],
      expiresIn: 86400 // 24 hours
    });

    console.log(`Vote "${vote}" cast by ${voter}`);
  }

  async getVotes(proposalKey: string) {
    const votes = await this.publicClient
      .buildQuery()
      .where([
        eq('type', 'vote'),
        eq('proposalKey', proposalKey)
      ])
      .execute();

    const results = { yes: 0, no: 0, total: 0 };

    for (const vote of votes) {
      const voteValue = decoder.decode(vote.payload);
      if (voteValue === 'yes') results.yes++;
      else if (voteValue === 'no') results.no++;
      results.total++;
    }

    return results;
  }
}

// Usage
async function main() {
  const walletClient = createWalletClient({
    privateKey: process.env.PRIVATE_KEY!,
    rpcUrl: process.env.RPC_URL!
  });

  const publicClient = createPublicClient({
    rpcUrl: process.env.RPC_URL!,
    wsUrl: process.env.WS_URL
  });

  const voting = new VotingSystem(walletClient, publicClient);

  // Create a proposal
  const proposalKey = await voting.createProposal(
    'Should we implement feature X?',
    60 // 1 hour
  );

  // Cast some votes
  await voting.castVote(proposalKey, 'yes', 'alice');
  await voting.castVote(proposalKey, 'no', 'bob');
  await voting.castVote(proposalKey, 'yes', 'charlie');

  // Check results
  const results = await voting.getVotes(proposalKey);
  console.log('Voting results:', results);
}

main().catch(console.error);
```

## Query Operations

### Comparison Operators

```typescript
import { eq, ne, gt, gte, lt, lte, like } from 'arkiv-sdk';

// Equal
eq('status', 'active')

// Not equal
ne('type', 'draft')

// Greater than
gt('score', '100')

// Greater than or equal
gte('timestamp', Date.now().toString())

// Less than
lt('expiry', Date.now().toString())

// Less than or equal
lte('priority', '5')

// Pattern matching
like('title', '%important%')
```

### Complex Queries

```typescript
// Multiple conditions (AND)
const results = await publicClient
  .buildQuery()
  .where([
    eq('type', 'message'),
    gt('timestamp', yesterdayTimestamp),
    eq('status', 'published')
  ])
  .limit(50)
  .execute();
```

## Best Practices

1. **Entity Expiration**: Always set appropriate expiration times to prevent data bloat
2. **Attribute Indexing**: Use meaningful attributes for efficient querying
3. **Batch Operations**: Use `mutateEntities` for multiple operations to save gas
4. **Error Handling**: Wrap SDK calls in try-catch blocks
5. **Content Types**: Use proper MIME types for payload content
6. **Key Management**: Store private keys securely, never in code

## Troubleshooting

### Common Issues

1. **Connection Errors**: Verify RPC and WebSocket URLs are correct
2. **Transaction Failures**: Check account balance and network status
3. **Query Timeouts**: Reduce query scope or increase timeout limits
4. **Type Errors**: Ensure TypeScript configuration matches requirements

### Debug Mode

Enable debug logging:

```typescript
// Add to environment variables
DEBUG=arkiv-sdk:*
```

## Next Steps

- Explore the full SDK documentation
- Join the Arkiv community for support
- Build more complex applications with entity relationships
- Implement real-time features with event subscriptions

This tutorial provides a solid foundation for building applications with Arkiv SDK. The entity-based architecture offers flexible data modeling while maintaining decentralization and immutability.
