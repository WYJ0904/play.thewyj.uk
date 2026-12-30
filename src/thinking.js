// Only public tiles and this seat's own hand are sent to the calculator.
let worker,sequence=0
const tasks=new Map()
function think(game){
 const i=game.turn
 const players=game.players.map((p,j)=>i===j?p:{river:p.river,melds:p.melds,riichi:p.riichi})
 return new Promise(resolve=>{
 const key=++sequence
 const finish=value=>{tasks.delete(key);clearTimeout(timeout);resolve(value)}
 const timeout=setTimeout(()=>finish(undefined),2500)
 try{
 if(!worker){
 const url=URL.createObjectURL(new Blob([WORKER_CODE],{type:'text/javascript'}))
 worker=new Worker(url);URL.revokeObjectURL(url)
 worker.onmessage=({data})=>tasks.get(data.key)?.(data.value)
 worker.onerror=()=>{worker.terminate();worker=null;for(const resolve of tasks.values())resolve(undefined)}
 }
 tasks.set(key,finish)
 worker.postMessage({key,players,i,indicators:game.indicators(),difficulty:game.difficulty})
 }catch{finish(undefined)}
 })
}
module.exports=think
