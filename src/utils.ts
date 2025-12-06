import * as fs from 'fs/promises';
import * as path from 'path';

/**
 * Validate that the requested path is within the allowed root (if set)
 */
function validatePath(requestedPath: string, allowedRoot?: string): string {
  const resolvedRequested = path.resolve(requestedPath);
  
  if (allowedRoot) {
    const resolvedRoot = path.resolve(allowedRoot);
    if (!resolvedRequested.startsWith(resolvedRoot)) {
      throw new Error(`Path "${requestedPath}" is outside allowed root "${allowedRoot}"`);
    }
  }
  
  return resolvedRequested;
}

export interface FileTreeItem {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size?: number;
  children?: FileTreeItem[];
}

/**
 * Recursively list files in a directory, similar to tree command
 */
export async function listFilesRecursive(
  rootPath: string,
  subFolder?: string,
  filter?: RegExp,
  allowedRoot?: string
): Promise<FileTreeItem[]> {
  const validatedRoot = validatePath(rootPath, allowedRoot);
  const basePath = subFolder ? path.join(validatedRoot, subFolder) : validatedRoot;
  
  // Validate the base path as well
  validatePath(basePath, allowedRoot);
  
  async function buildTree(currentPath: string, relativePath: string = ''): Promise<FileTreeItem[]> {
    const items: FileTreeItem[] = [];
    
    try {
      const entries = await fs.readdir(currentPath, { withFileTypes: true });
      
      for (const entry of entries) {
        const fullPath = path.join(currentPath, entry.name);
        const itemRelativePath = path.join(relativePath, entry.name);
        
        // Skip hidden files and directories
        if (entry.name.startsWith('.')) {
          continue;
        }
        
        if (entry.isDirectory()) {
          const children = await buildTree(fullPath, itemRelativePath);
          items.push({
            name: entry.name,
            path: itemRelativePath,
            type: 'directory',
            children: children.length > 0 ? children : undefined
          });
        } else if (entry.isFile()) {
          // Apply filter if provided
          if (filter && !filter.test(entry.name)) {
            continue;
          }
          
          const stats = await fs.stat(fullPath);
          items.push({
            name: entry.name,
            path: itemRelativePath,
            type: 'file',
            size: stats.size
          });
        }
      }
    } catch (error) {
      // Skip directories we can't read
      console.error(`Error reading directory ${currentPath}:`, error);
    }
    
    return items.sort((a, b) => {
      // Directories first, then files, both alphabetically
      if (a.type !== b.type) {
        return a.type === 'directory' ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });
  }
  
  return buildTree(basePath, subFolder || '');
}

/**
 * Format file tree as a string (tree-like output)
 */
export function formatFileTree(items: FileTreeItem[], prefix: string = '', isLast: boolean = true): string {
  let output = '';
  
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const isLastItem = i === items.length - 1;
    const currentPrefix = prefix + (isLast ? '└── ' : '├── ');
    const nextPrefix = prefix + (isLast ? '    ' : '│   ');
    
    if (item.type === 'directory') {
      output += `${currentPrefix}${item.name}/\n`;
      if (item.children && item.children.length > 0) {
        output += formatFileTree(item.children, nextPrefix, isLastItem);
      }
    } else {
      const sizeStr = item.size ? ` (${formatFileSize(item.size)})` : '';
      output += `${currentPrefix}${item.name}${sizeStr}\n`;
    }
  }
  
  return output;
}

/**
 * Format file size in human-readable format
 */
function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
}

/**
 * Read file content
 */
export async function readFileContent(
  rootPath: string,
  filePath: string,
  allowedRoot?: string
): Promise<string> {
  const validatedRoot = validatePath(rootPath, allowedRoot);
  const fullPath = path.join(validatedRoot, filePath);
  
  // Security check: ensure the resolved path is within rootPath
  const resolvedPath = path.resolve(fullPath);
  const resolvedRoot = path.resolve(validatedRoot);
  
  if (!resolvedPath.startsWith(resolvedRoot)) {
    throw new Error(`Path traversal detected: ${filePath} is outside root directory`);
  }
  
  // Additional check if allowedRoot is set
  if (allowedRoot) {
    validatePath(resolvedPath, allowedRoot);
  }
  
  return await fs.readFile(fullPath, 'utf-8');
}

/**
 * Search for pattern in files (like grep/ripgrep)
 */
export interface SearchResult {
  file: string;
  line: number;
  content: string;
  match: string;
}

export async function searchInFiles(
  rootPath: string,
  pattern: string,
  maxResults: number = 1000,
  allowedRoot?: string
): Promise<SearchResult[]> {
  const validatedRoot = validatePath(rootPath, allowedRoot);
  const results: SearchResult[] = [];
  const regex = new RegExp(pattern, 'gi');
  
  async function searchInDirectory(dirPath: string, relativePath: string = ''): Promise<void> {
    try {
      const entries = await fs.readdir(dirPath, { withFileTypes: true });
      
      for (const entry of entries) {
        // Skip hidden files and directories
        if (entry.name.startsWith('.')) {
          continue;
        }
        
        const fullPath = path.join(dirPath, entry.name);
        const itemRelativePath = path.join(relativePath, entry.name);
        
        if (entry.isDirectory()) {
          await searchInDirectory(fullPath, itemRelativePath);
        } else if (entry.isFile()) {
          try {
            const content = await fs.readFile(fullPath, 'utf-8');
            const lines = content.split('\n');
            
            for (let i = 0; i < lines.length; i++) {
              const line = lines[i];
              const matches = line.match(regex);
              
              if (matches) {
                for (const match of matches) {
                  results.push({
                    file: itemRelativePath,
                    line: i + 1,
                    content: line.trim(),
                    match: match
                  });
                  
                  if (results.length >= maxResults) {
                    return;
                  }
                }
              }
            }
          } catch (error) {
            // Skip binary files or files we can't read
            continue;
          }
        }
      }
    } catch (error) {
      // Skip directories we can't read
      return;
    }
  }
  
  await searchInDirectory(validatedRoot);
  return results;
}

