const {hint}=require('./mahjongAI')({})
self.onmessage=({data:{key,i,players,indicators,difficulty}})=>{
 const value=hint.call({players,indicators:()=>indicators,difficulty},i)
 self.postMessage({key,value})
}
