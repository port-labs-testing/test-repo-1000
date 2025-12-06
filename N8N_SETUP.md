# Quick Start: Connecting to n8n

## Step 1: Start the HTTP MCP Server

```bash
cd filesystem-mcp
npm install
npm run build
npm run start:http
```

The server will start on `http://localhost:3000/message`

**If n8n is running in Docker**, you may need to:
- Use `host.docker.internal` instead of `localhost` 
- Or expose the port in docker-compose.yml

## Step 2: Configure n8n MCP Client Node

1. **Add MCP Client Tool node** to your workflow (before or connected to your AI Agent node)

2. **Configure the Parameters tab**:
   - **Endpoint**: `http://localhost:3000/message`
     - If n8n is in Docker: `http://host.docker.internal:3000/message`
   - **Server Transport**: Select `HTTP Streamable`
   - **Authentication**: Select `None`
   - **Tools to Include**: Select `All`

3. **Connect to AI Agent**:
   - Make sure the MCP Client node is connected to your AI Agent node
   - The AI agent will automatically have access to:
     - `list_files` - List files in directory tree
     - `read_file` - Read file contents
     - `exact_search` - Search in file contents

## Step 3: Test

Execute your workflow and ask your AI agent to:
- "List all TypeScript files in the project"
- "Read the package.json file"
- "Search for 'function' in all files"

## Troubleshooting

### Connection Issues

**If you see connection errors:**

1. **Check the server is running**:
   ```bash
   curl http://localhost:3000/message
   ```

2. **If n8n is in Docker**, make sure:
   - The MCP server port (3000) is accessible from the Docker container
   - Use `host.docker.internal` instead of `localhost`
   - Or add the server to docker-compose.yml

3. **Check firewall/network**: Ensure port 3000 is not blocked

### Adding to Docker Compose

If you want to run the MCP server as a Docker service, add to `docker-compose.yml`:

```yaml
  mcp-server:
    build:
      context: ./filesystem-mcp
    container_name: mcp-server
    restart: unless-stopped
    ports:
      - "3000:3000"
    volumes:
      - /path/to/your/project:/workspace:ro
    environment:
      - FILESYSTEM_MCP_ROOT=/workspace
      - PORT=3000
```

Then use endpoint: `http://mcp-server:3000/message` in n8n (if in same network) or `http://localhost:3000/message` from host.

