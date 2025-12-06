#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { listFilesRecursive, formatFileTree, readFileContent, searchInFiles } from './utils.js';
import * as http from 'http';

const SERVER_NAME = 'filesystem-mcp-server';
const SERVER_VERSION = '1.0.0';

class FilesystemMCPServer {
  private server: Server;
  private allowedRoot?: string;
  private transports: Map<string, SSEServerTransport> = new Map();
  private toolsListHandler?: (request: any) => Promise<any>;
  private toolsCallHandler?: (request: any) => Promise<any>;

  constructor(allowedRoot?: string) {
    this.allowedRoot = allowedRoot;
    this.server = new Server(
      {
        name: SERVER_NAME,
        version: SERVER_VERSION,
      },
      {
        capabilities: {
          tools: {},
        },
      }
    );

    this.setupHandlers();
  }

  private setupHandlers(): void {
    // List available tools
    this.toolsListHandler = async () => {
      return {
        tools: [
          {
            name: 'list_files',
            description: 'List files in a directory tree structure, similar to the tree command. Returns a hierarchical view of files and directories. Uses FILESYSTEM_MCP_ROOT as the base directory.',
            inputSchema: {
              type: 'object',
              properties: {
                sub_folder: {
                  type: 'string',
                  description: 'Optional subfolder path to list files under (relative to FILESYSTEM_MCP_ROOT)',
                },
                filter: {
                  type: 'string',
                  description: 'Optional regex pattern to filter file types (e.g., "\\.ts$" for TypeScript files)',
                },
              },
              required: [],
            },
          },
          {
            name: 'read_file',
            description: 'Read and return the complete content of a file. Uses FILESYSTEM_MCP_ROOT as the base directory.',
            inputSchema: {
              type: 'object',
              properties: {
                file_path: {
                  type: 'string',
                  description: 'Path of the file to read (relative to FILESYSTEM_MCP_ROOT)',
                },
              },
              required: ['file_path'],
            },
          },
          {
            name: 'exact_search',
            description: 'Search for a pattern in file contents across all files in a directory, similar to grep or ripgrep. Uses FILESYSTEM_MCP_ROOT as the base directory.',
            inputSchema: {
              type: 'object',
              properties: {
                pattern: {
                  type: 'string',
                  description: 'Regex pattern to search for in file contents',
                },
              },
              required: ['pattern'],
            },
          },
        ],
      };
    };
    
    this.server.setRequestHandler(ListToolsRequestSchema, this.toolsListHandler);

    // Handle tool calls
    this.toolsCallHandler = async (request: any) => {
      const { name, arguments: args } = request.params;

      try {
        switch (name) {
          case 'list_files': {
            if (!this.allowedRoot) {
              throw new Error('FILESYSTEM_MCP_ROOT environment variable is required');
            }

            const subFolder = args?.sub_folder as string | undefined;
            const filterStr = args?.filter as string | undefined;

            const filter = filterStr ? new RegExp(filterStr) : undefined;
            const items = await listFilesRecursive(this.allowedRoot, subFolder, filter, this.allowedRoot);
            const treeOutput = formatFileTree(items);

            return {
              content: [
                {
                  type: 'text',
                  text: treeOutput || 'No files found',
                },
              ],
            };
          }

          case 'read_file': {
            if (!this.allowedRoot) {
              throw new Error('FILESYSTEM_MCP_ROOT environment variable is required');
            }

            const filePath = args?.file_path as string;

            if (!filePath) {
              throw new Error('file_path parameter is required');
            }

            const content = await readFileContent(this.allowedRoot, filePath, this.allowedRoot);

            return {
              content: [
                {
                  type: 'text',
                  text: content,
                },
              ],
            };
          }

          case 'exact_search': {
            if (!this.allowedRoot) {
              throw new Error('FILESYSTEM_MCP_ROOT environment variable is required');
            }

            const pattern = args?.pattern as string;

            if (!pattern) {
              throw new Error('pattern parameter is required');
            }

            const results = await searchInFiles(this.allowedRoot, pattern, 1000, this.allowedRoot);

            if (results.length === 0) {
              return {
                content: [
                  {
                    type: 'text',
                    text: `No matches found for pattern: ${pattern}`,
                  },
                ],
              };
            }

            // Format results similar to grep output
            const formattedResults = results
              .map((result) => `${result.file}:${result.line}:${result.content}`)
              .join('\n');

            const summary = `Found ${results.length} match(es) for pattern "${pattern}":\n\n`;

            return {
              content: [
                {
                  type: 'text',
                  text: summary + formattedResults,
                },
              ],
            };
          }

          default:
            throw new Error(`Unknown tool: ${name}`);
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        return {
          content: [
            {
              type: 'text',
              text: `Error: ${errorMessage}`,
            },
          ],
          isError: true,
        };
      }
    };
    
    this.server.setRequestHandler(CallToolRequestSchema, this.toolsCallHandler);
  }

  async run(port: number = 3000): Promise<void> {
    const httpServer = http.createServer(async (req, res) => {
      try {
        const url = new URL(req.url || '/', `http://${req.headers.host}`);
        
        console.error(`[${req.method}] ${url.pathname}${url.search}`);
        
        // Handle CORS for OPTIONS
        if (req.method === 'OPTIONS') {
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
          res.writeHead(200);
          res.end();
          return;
        }
        
        // Handle SSE connection (GET request)
        if (req.method === 'GET' && url.pathname === '/message') {
          // Set CORS headers before creating transport
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
          
          const transport = new SSEServerTransport('/message', res);
          const sessionId = transport.sessionId;
          this.transports.set(sessionId, transport);
          
          console.error(`New SSE connection established: ${sessionId}`);
          
          transport.onclose = () => {
            console.error(`SSE connection closed: ${sessionId}`);
            this.transports.delete(sessionId);
          };
          
          transport.onerror = (error: Error) => {
            console.error(`SSE transport error: ${error.message}`);
          };
          
          // Server.connect() automatically calls transport.start()
          await this.server.connect(transport);
          return;
        }

        // Handle POST messages
        if (req.method === 'POST' && (url.pathname === '/message' || url.pathname === '/')) {
          const sessionId = url.searchParams.get('session') || 
                           url.searchParams.get('sessionId') ||
                           req.headers['x-session-id'] as string;
          
          // Log request details for debugging
          console.error(`POST request to ${url.pathname}`);
          console.error(`Query params: ${url.search}`);
          console.error(`Headers:`, JSON.stringify(req.headers, null, 2));
          console.error(`Session ID from query/headers: ${sessionId || 'none'}`);
          console.error(`Active sessions: ${Array.from(this.transports.keys()).join(', ')}`);
          
          if (sessionId && this.transports.has(sessionId)) {
            const transport = this.transports.get(sessionId)!;
            // handlePostMessage will write headers, so don't set them here
            await transport.handlePostMessage(req, res);
            return;
          }
          
          // If no session ID, n8n is using POST-only mode (not SSE)
          // Handle all messages via POST without requiring SSE connection
          if (!sessionId) {
            let body = '';
            req.on('data', (chunk: Buffer) => {
              body += chunk.toString();
            });
            
            req.on('end', async () => {
              try {
                const message = JSON.parse(body);
                console.error(`Received message without session:`, JSON.stringify(message, null, 2));
                
                // Handle initialize message
                if (message.method === 'initialize') {
                  const initResult = {
                    protocolVersion: message.params.protocolVersion || '2024-11-05',
                    capabilities: {
                      tools: {}
                    },
                    serverInfo: {
                      name: SERVER_NAME,
                      version: SERVER_VERSION
                    }
                  };
                  
                  res.setHeader('Access-Control-Allow-Origin', '*');
                  res.setHeader('Content-Type', 'application/json');
                  res.writeHead(200);
                  res.end(JSON.stringify({
                    jsonrpc: '2.0',
                    id: message.id,
                    result: initResult
                  }));
                  return;
                }
                
                // Handle initialized notification (no response needed)
                if (message.method === 'notifications/initialized') {
                  res.setHeader('Access-Control-Allow-Origin', '*');
                  res.writeHead(202); // Accepted
                  res.end();
                  return;
                }
                
                // Handle other requests in POST-only mode
                // Call our handlers directly
                try {
                  let result: any;
                  
                  if (message.method === 'tools/list' && this.toolsListHandler) {
                    result = await this.toolsListHandler({ params: message.params || {} });
                  } else if (message.method === 'tools/call' && this.toolsCallHandler) {
                    result = await this.toolsCallHandler({ params: message.params });
                  } else {
                    throw new Error(`Unknown method: ${message.method}`);
                  }
                  
                  res.setHeader('Access-Control-Allow-Origin', '*');
                  res.setHeader('Content-Type', 'application/json');
                  res.writeHead(200);
                  res.end(JSON.stringify({
                    jsonrpc: '2.0',
                    id: message.id,
                    result: result
                  }));
                } catch (error) {
                  console.error('Error processing request:', error);
                  res.setHeader('Access-Control-Allow-Origin', '*');
                  res.setHeader('Content-Type', 'application/json');
                  res.writeHead(500);
                  res.end(JSON.stringify({
                    jsonrpc: '2.0',
                    id: message.id,
                    error: {
                      code: -32603,
                      message: error instanceof Error ? error.message : String(error)
                    }
                  }));
                }
              } catch (e) {
                console.error('Error handling message:', e);
                res.setHeader('Access-Control-Allow-Origin', '*');
                res.setHeader('Content-Type', 'application/json');
                
                // If it's a notification (no id), just return 202 Accepted
                const message = JSON.parse(body);
                if (!message.id) {
                  res.writeHead(202);
                  res.end();
                  return;
                }
                
                res.writeHead(500);
                res.end(JSON.stringify({
                  jsonrpc: '2.0',
                  id: message.id,
                  error: {
                    code: -32603,
                    message: e instanceof Error ? e.message : String(e)
                  }
                }));
              }
            });
            return;
          }
          
          // No valid session - return error
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.writeHead(400);
          res.end(`No active SSE session. Session ID: ${sessionId || 'not provided'}. Available sessions: ${Array.from(this.transports.keys()).join(', ')}`);
          return;
        }

        // 404 for other routes
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.writeHead(404);
        res.end('Not Found');
      } catch (error) {
        console.error('Request error:', error);
        if (!res.headersSent) {
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.writeHead(500);
          res.end(`Internal Server Error: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    });

    httpServer.listen(port, '0.0.0.0', () => {
      console.error(`Filesystem MCP server running on http://0.0.0.0:${port}/message`);
      console.error(`Connect n8n MCP Client to: http://localhost:${port}/message`);
      console.error(`Or from Docker: http://host.docker.internal:${port}/message`);
    });

    // Add error handling
    httpServer.on('error', (error: Error) => {
      console.error('HTTP Server Error:', error);
    });
  }
}

// Get allowed root from environment variable (required)
// All operations will be constrained to this directory
const allowedRoot = process.env.FILESYSTEM_MCP_ROOT;

if (!allowedRoot) {
  console.error('Error: FILESYSTEM_MCP_ROOT environment variable is required');
  process.exit(1);
}
const port = parseInt(process.env.PORT || '3000', 10);

const server = new FilesystemMCPServer(allowedRoot);
server.run(port).catch(console.error);

