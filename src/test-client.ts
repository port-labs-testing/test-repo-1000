#!/usr/bin/env node

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListToolsResultSchema,
  CallToolResultSchema,
} from '@modelcontextprotocol/sdk/types.js';
import * as path from 'path';

async function testMCPServer() {
  // Get the path to the built server
  const serverPath = path.join(process.cwd(), 'dist', 'index.js');
  
  console.error('Connecting to MCP server at:', serverPath);
  
  const transport = new StdioClientTransport({
    command: 'node',
    args: [serverPath],
  });

  const client = new Client(
    {
      name: 'test-client',
      version: '1.0.0',
    },
    {
      capabilities: {},
    }
  );

  try {
    await client.connect(transport);
    console.error('Connected to MCP server\n');

    // Test 1: List available tools
    console.log('=== Test 1: List Tools ===');
    const toolsResponse = await client.request(
      { method: 'tools/list' },
      ListToolsResultSchema
    );
    console.log('Available tools:');
    toolsResponse.tools.forEach((tool: any) => {
      console.log(`  - ${tool.name}: ${tool.description}`);
    });
    console.log('');

    // Test 2: List files
    console.log('=== Test 2: List Files ===');
    const testLocation = process.cwd();
    console.log(`Listing files in: ${testLocation}`);
    const listFilesResponse = await client.request(
      {
        method: 'tools/call',
        params: {
          name: 'list_files',
          arguments: {
            location: testLocation,
            filter: '\\.(ts|js|json)$',
          },
        },
      },
      CallToolResultSchema
    );
    console.log('Result:');
    if (listFilesResponse.content && listFilesResponse.content[0] && 'text' in listFilesResponse.content[0]) {
      const textContent = listFilesResponse.content[0] as { type: string; text: string };
      console.log(textContent.text);
    }
    console.log('');

    // Test 3: Read a file
    console.log('=== Test 3: Read File ===');
    const readFileResponse = await client.request(
      {
        method: 'tools/call',
        params: {
          name: 'read_file',
          arguments: {
            location: process.cwd(),
            file_path: 'package.json',
          },
        },
      },
      CallToolResultSchema
    );
    console.log('File content:');
    if (readFileResponse.content && readFileResponse.content[0] && 'text' in readFileResponse.content[0]) {
      const textContent = readFileResponse.content[0] as { type: string; text: string };
      const text = textContent.text;
      console.log(text.substring(0, 500) + (text.length > 500 ? '...' : ''));
    }
    console.log('');

    // Test 4: Search in files
    console.log('=== Test 4: Exact Search ===');
    const searchResponse = await client.request(
      {
        method: 'tools/call',
        params: {
          name: 'exact_search',
          arguments: {
            location: process.cwd(),
            pattern: 'list_files',
          },
        },
      },
      CallToolResultSchema
    );
    console.log('Search results:');
    if (searchResponse.content && searchResponse.content[0] && 'text' in searchResponse.content[0]) {
      const textContent = searchResponse.content[0] as { type: string; text: string };
      const text = textContent.text;
      console.log(text.substring(0, 500) + (text.length > 500 ? '...' : ''));
    }
    console.log('');

    console.log('✅ All tests completed successfully!');
  } catch (error) {
    console.error('❌ Error:', error);
    process.exit(1);
  } finally {
    await client.close();
  }
}

testMCPServer().catch(console.error);

