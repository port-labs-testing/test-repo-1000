#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { listFilesRecursive, formatFileTree, readFileContent, searchInFiles } from './utils.js';

const SERVER_NAME = 'filesystem-mcp-server';
const SERVER_VERSION = '1.0.0';

class FilesystemMCPServer {
  private server: Server;
  private allowedRoot?: string;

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
    this.server.setRequestHandler(ListToolsRequestSchema, async () => {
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
    });

    // Handle tool calls
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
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
    });
  }

  async run(): Promise<void> {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error('Filesystem MCP server running on stdio');
  }
}

// Get allowed root from environment variable (required)
// All operations will be constrained to this directory
const allowedRoot = process.env.FILESYSTEM_MCP_ROOT;

if (!allowedRoot) {
  console.error('Error: FILESYSTEM_MCP_ROOT environment variable is required');
  process.exit(1);
}

const server = new FilesystemMCPServer(allowedRoot);
server.run().catch(console.error);

