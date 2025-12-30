# Filesystem MCP Server


A Model Context Protocol (MCP) server that provides filesystem operations for n8n AI agents. This server enables your n8n bot to list files, read file contents, and search through files.

## Features

- **list_files**: List files in a directory tree structure (similar to `tree` command)
- **read_file**: Read and return the complete content of a file
- **exact_search**: Search for patterns in file contents (similar to `grep` or `ripgrep`)

## Installation

1. Install dependencies:
```bash
npm install
```

2. Build the project:
```bash
npm run build
```

## Usage

### Running the Server

The server communicates via stdio (standard input/output) using JSON-RPC 2.0, which is the standard for MCP servers.

```bash
npm start
```

Or for development:
```bash
npm run dev
```

### Environment Variables

- `FILESYSTEM_MCP_ROOT`: Root directory path for filesystem operations (defaults to current working directory)

Example:
```bash
FILESYSTEM_MCP_ROOT=/path/to/your/project npm start
```

## Tools

### 1. list_files

Lists files in a directory tree structure.

**Parameters:**
- `location` (required): Root path to list files from
- `sub_folder` (optional): Subfolder path to list files under (relative to location)
- `filter` (optional): Regex pattern to filter file types (e.g., `"\\.ts$"` for TypeScript files)

**Example:**
```json
{
  "location": "/path/to/project",
  "sub_folder": "src",
  "filter": "\\.ts$"
}
```

### 2. read_file

Reads and returns the complete content of a file.

**Parameters:**
- `location` (required): Root path where the file is located
- `file_path` (required): Path of the file to read (relative to location)

**Example:**
```json
{
  "location": "/path/to/project",
  "file_path": "src/index.ts"
}
```

### 3. exact_search

Searches for a pattern in file contents across all files in a directory.

**Parameters:**
- `location` (required): Root path to search in
- `pattern` (required): Regex pattern to search for in file contents

**Example:**
```json
{
  "location": "/path/to/project",
  "pattern": "function.*list"
}
```

## Integration with n8n

This MCP server can be used with n8n's MCP Client Tool node. n8n supports **HTTP Streamable (SSE)** transport, so you'll need to run the HTTP version of the server.

### Step-by-Step Setup

#### 1. Build the Project

```bash
cd filesystem-mcp
npm install
npm run build
```

#### 2. Start the HTTP MCP Server

Run the HTTP server (which uses Server-Sent Events/SSE):

```bash
# Option A: Using npm script
npm run start:http

# Option B: Direct node command
node dist/server-http.js

# Option C: With custom port and root directory
PORT=3000 FILESYSTEM_MCP_ROOT=/path/to/your/project node dist/server-http.js
```

The server will start on `http://localhost:3000/message` by default (or the port specified in `PORT` env var).

**Note:** If n8n is running in Docker, you may need to:
- Use `host.docker.internal` instead of `localhost` if accessing from Docker
- Or add the MCP server to your docker-compose.yml (see below)

#### 3. Configure n8n MCP Client Node

In your n8n workflow:

1. **Add an MCP Client Tool node** to your AI agent workflow
2. **Configure the node**:
   - **Endpoint**: `http://localhost:3000/message` (or `http://host.docker.internal:3000/message` if n8n is in Docker)
   - **Server Transport**: Select `HTTP Streamable`
   - **Authentication**: Select `None` (unless you add auth later)
   - **Tools to Include**: Select `All` (or choose specific tools)

3. **Connect to your AI Agent**:
   - Make sure the MCP Client node is connected to your AI agent node
   - The tools (`list_files`, `read_file`, `exact_search`) will be automatically available to your AI agent

#### 4. Test the Connection

Execute the workflow and check that:
- The MCP Client node connects successfully (no errors)
- Your AI agent can see and use the three filesystem tools

### Running in Docker (Optional)

If you want to run the MCP server as a Docker service alongside n8n, add this to your `docker-compose.yml`:

```yaml
  mcp-server:
    build:
      context: ./filesystem-mcp
      dockerfile: Dockerfile
    container_name: mcp-server
    restart: unless-stopped
    ports:
      - "3000:3000"
    volumes:
      - /path/to/your/project:/workspace:ro  # Mount the directory you want to access
    environment:
      - FILESYSTEM_MCP_ROOT=/workspace
      - PORT=3000
    networks:
      - default
```

Then in n8n, use endpoint: `http://mcp-server:3000/message` (or `http://localhost:3000/message` if accessing from host).

### Alternative: Using stdio Transport

If your n8n version supports stdio transport, you can use the stdio version:

1. **Configure the MCP Client Tool node**:
   - **Server Transport**: Select `stdio` (if available)
   - **Command**: `node`
   - **Args**: `["/absolute/path/to/filesystem-mcp/dist/index.js"]`
   - **Environment Variables**: 
     ```
     FILESYSTEM_MCP_ROOT=/path/to/your/project
     ```

2. **Run the stdio server**:
   ```bash
   npm start
   ```

## Testing

### Option 1: Using the Test Client Script (Recommended)

A test client script is included to test all three tools:

```bash
# Build the project first
npm run build

# Run the test client
npm test
```

The test client will:
1. Connect to the MCP server
2. List all available tools
3. Test `list_files` with a filter
4. Test `read_file` on `package.json`
5. Test `exact_search` for a pattern

### Option 2: Manual JSON-RPC Testing

You can test the server manually by sending JSON-RPC 2.0 messages via stdin:

1. **Initialize the connection** (send this first):
```bash
echo '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"test-client","version":"1.0.0"}}}' | node dist/index.js
```

2. **List tools**:
```bash
echo '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}' | node dist/index.js
```

3. **Call list_files tool**:
```bash
echo '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"list_files","arguments":{"location":"'$(pwd)'","filter":"\\.(ts|js)$"}}}' | node dist/index.js
```

4. **Call read_file tool**:
```bash
echo '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"read_file","arguments":{"location":"'$(pwd)'","file_path":"package.json"}}}' | node dist/index.js
```

5. **Call exact_search tool**:
```bash
echo '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"exact_search","arguments":{"location":"'$(pwd)'","pattern":"list_files"}}}' | node dist/index.js
```

### Option 3: Using a Simple Node.js Script

Create a test file `manual-test.js`:

```javascript
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const server = spawn('node', [join(__dirname, 'dist', 'index.js')], {
  stdio: ['pipe', 'pipe', 'inherit']
});

// Initialize
server.stdin.write(JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'test', version: '1.0.0' }
  }
}) + '\n');

// List tools
server.stdin.write(JSON.stringify({
  jsonrpc: '2.0',
  id: 2,
  method: 'tools/list',
  params: {}
}) + '\n');

// Call list_files
server.stdin.write(JSON.stringify({
  jsonrpc: '2.0',
  id: 3,
  method: 'tools/call',
  params: {
    name: 'list_files',
    arguments: {
      location: process.cwd(),
      filter: '\\.(ts|js)$'
    }
  }
}) + '\n');

server.stdout.on('data', (data) => {
  console.log('Response:', data.toString());
});

server.on('close', (code) => {
  console.log(`Server exited with code ${code}`);
});
```

Then run:
```bash
node manual-test.js
```

## Security Notes

- The server includes path traversal protection to ensure files can only be accessed within the specified root directory
- Hidden files and directories (starting with `.`) are excluded from listings and searches
- Binary files are skipped during search operations

## Development

```bash
# Install dependencies
npm install

# Build TypeScript
npm run build

# Run in development mode
npm run dev
```

## License

ISC

