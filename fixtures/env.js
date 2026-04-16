const command = process.argv[2];
const key = process.argv[3];
const value = process.argv[4];

switch (command) {
  case 'list': console.log('LLM_PROVIDER\nAPI_KEY\nDATABASE_URL'); break;
  case 'has': console.log(key ? 'true' : 'false'); break;
  case 'set': console.log(`Set ${key}=${value}`); break;
  case 'delete': console.log(`Deleted ${key}`); break;
  default: console.log('Usage: node env.js [list|has|set|delete] [key] [value]');
}
