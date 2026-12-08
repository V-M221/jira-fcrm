import {resolve} from 'node:path';
import {createCollaborationServer} from './collaboration-http.mjs';
const port=Number(process.env.FCRM_COLLAB_PORT || 8787),host=process.env.FCRM_COLLAB_HOST || '127.0.0.1';
const path=resolve(process.env.FCRM_COLLAB_DATA || './collaboration-data/decks.json');
const allowedOrigin=process.env.FCRM_COLLAB_ORIGIN || 'https://jit.o3.ru';
if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid port');
createCollaborationServer({path,allowedOrigin}).listen(port,host,()=>console.log('Collaboration server listening on '+host+':'+port));
