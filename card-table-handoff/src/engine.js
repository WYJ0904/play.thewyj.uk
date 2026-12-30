'use strict';
const Game = (() => {
  const range=n=>Array.from({length:n},(_,i)=>i);
  const shuffle=(a,rng=Math.random)=>{a=[...a];for(let i=a.length-1;i>0;i--){let j=Math.floor(rng()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
  const names=['你','北辰','秋山','青禾','石墨','远川'];
  const pick=(a,rng=Math.random)=>a[Math.floor(rng()*a.length)];
  const sum=a=>a.reduce((x,y)=>x+y,0);
  const standard=()=>range(52).map(i=>({id:i,r:i%13+2,s:Math.floor(i/13)}));
  const rankName=r=>({11:'J',12:'Q',13:'K',14:'A',15:'2',16:'小王',17:'大王'}[r]||String(r));
  const cmp=(a,b)=>{for(let i=0;i<Math.max(a.length,b.length);i++)if((a[i]||0)!==(b[i]||0))return (a[i]||0)-(b[i]||0);return 0};
  function handScore(cards){
    const cnt=Array(15).fill(0), suits=Array.from({length:4},()=>[]);
    for(const c of cards){cnt[c.r]++;suits[c.s].push(c.r)}
    const ranks=range(13).map(i=>14-i).filter(r=>cnt[r]>0);
    const straight=rs=>{const a=new Set(rs);if(a.has(14))a.add(1);for(let i=14;i>=5;i--)if([0,1,2,3,4].every(d=>a.has(i-d)))return i;return 0};
    const fs=suits.find(a=>a.length>=5);
    if(fs){const st=straight(fs);if(st)return [8,st]}
    const four=ranks.find(r=>cnt[r]===4);if(four)return [7,four,ranks.find(r=>r!==four)];
    const triples=ranks.filter(r=>cnt[r]>=3), pair=ranks.find(r=>r!==triples[0]&&cnt[r]>=2);
    if(triples.length&&pair)return [6,triples[0],pair];
    if(fs)return [5,...fs.sort((a,b)=>b-a).slice(0,5)];
    const st=straight(ranks);if(st)return [4,st];
    if(triples.length)return [3,triples[0],...ranks.filter(r=>r!==triples[0]).slice(0,2)];
    const pairs=ranks.filter(r=>cnt[r]>=2);
    if(pairs.length>=2)return [2,...pairs.slice(0,2),ranks.find(r=>!pairs.slice(0,2).includes(r))];
    if(pairs.length)return [1,pairs[0],...ranks.filter(r=>r!==pairs[0]).slice(0,3)];
    return [0,...ranks.slice(0,5)];
  }
  const pokerNames=['高牌','一对','两对','三条','顺子','同花','葫芦','四条','同花顺'];
  class Poker{
    constructor(opts={}){this.rng=opts.rng||Math.random;this.difficulty=opts.difficulty||'normal';this.n=opts.n||6;this.players=range(this.n).map(i=>({name:names[i],stack:1000}));this.dealer=this.n-1;this.round=0;this.log=[];this.start()}
    add(t){this.log.unshift(t);this.log=this.log.slice(0,30)}
    start(){
      if(this.players.filter(p=>p.stack>0).length<2){this.players.forEach(p=>p.stack=1000);this.add('积分已重置')}
      // Refill eliminated seats between hands, not during a hand.
      this.players.forEach(p=>{if(p.stack===0)p.stack=1000});
      this.round++;this.dealer=(this.dealer+1)%this.n;this.deck=shuffle(standard(),this.rng);this.board=[];this.phase='pre';this.done=false;this.message='';this.high=10;this.minRaise=10;this.raiseClosed=new Set();this.log=[];
      this.players.forEach(p=>Object.assign(p,{cards:[],bet:0,total:0,fold:false,action:''}));
      for(let j=0;j<2;j++)for(let i=1;i<=this.n;i++)this.players[(this.dealer+i)%this.n].cards.push(this.deck.pop());
      let sb=(this.dealer+1)%this.n,bb=(this.dealer+2)%this.n;
      this.pay(sb,5);this.players[sb].action='小盲 5';this.pay(bb,10);this.players[bb].action='大盲 10';
      this.high=Math.max(...this.players.map(p=>p.bet));this.pending=new Set(this.able());this.turn=bb;this.add('第 '+this.round+' 局 · 盲注 5 / 10');this.advance()
    }
    able(){return range(this.n).filter(i=>!this.players[i].fold&&this.players[i].stack>0)}
    live(){return range(this.n).filter(i=>!this.players[i].fold)}
    pay(i,n){let p=this.players[i],v=Math.max(0,Math.min(p.stack,n));p.stack-=v;p.bet+=v;p.total+=v;return v}
    pot(){return sum(this.players.map(p=>p.total))}
    legal(i=this.turn){
      if(this.done||i!==this.turn||!this.pending.has(i))return null;
      const p=this.players[i],toCall=Math.max(0,this.high-p.bet),max=p.stack+p.bet,min=this.high+this.minRaise;
      return {call:Math.min(p.stack,toCall),check:toCall===0,fold:toCall>0,canRaise:max>this.high&&!this.raiseClosed.has(i)&&this.able().length>1,min:Math.min(max,min),max};
    }
    act(i,kind,target){
      const l=this.legal(i);if(!l)return false;const p=this.players[i];if(kind==='fold'&&!l.fold)return false;
      if(kind==='raise'&&(!l.canRaise||!Number.isInteger(target)||target<l.min||target>l.max))return false;
      if(!['fold','call','raise'].includes(kind))return false;
      this.pending.delete(i);this.raiseClosed.add(i);
      if(kind==='fold'){p.fold=true;p.action='弃牌'}
      else if(kind==='call'){let a=this.pay(i,l.call);p.action=a?'跟注 '+a:'过牌';if(p.stack===0)p.action+=' · 全下'}
      else{
        const before=this.high;this.pay(i,target-p.bet);this.high=p.bet;p.action=p.stack===0?'全下 '+p.bet:'加注至 '+p.bet;
        const full=p.bet-before>=this.minRaise;
        if(full){this.minRaise=p.bet-before;this.raiseClosed=new Set([i]);this.pending=new Set(this.able().filter(j=>j!==i))}
        else{for(const j of this.able())if(j!==i&&this.players[j].bet<this.high)this.pending.add(j)}
      }
      this.add(p.name+'：'+p.action);this.advance();return true;
    }
    advance(){
      for(let z=0;z<6;z++){
        if(this.live().length===1){this.finish();return}
        for(const i of [...this.pending])if(!this.able().includes(i))this.pending.delete(i);
        if(this.able().length<=1){for(const i of [...this.pending])if(this.players[i].bet>=this.high)this.pending.delete(i)}
        if(this.pending.size){for(let j=1;j<=this.n;j++){let i=(this.turn+j)%this.n;if(this.pending.has(i)){this.turn=i;return}}}
        if(this.phase==='river'){this.finish();return}
        this.deck.pop();if(this.phase==='pre'){this.board.push(this.deck.pop(),this.deck.pop(),this.deck.pop());this.phase='flop'}else if(this.phase==='flop'){this.board.push(this.deck.pop());this.phase='turn'}else{this.board.push(this.deck.pop());this.phase='river'}
        this.high=0;this.minRaise=10;this.raiseClosed=new Set();this.players.forEach(p=>{p.bet=0;if(!p.fold)p.action=''});this.turn=this.dealer;this.pending=new Set(this.able());this.add({flop:'翻牌',turn:'转牌',river:'河牌'}[this.phase])
      }
    }
    finish(){
      const live=this.live(),layers=[...new Set(this.players.map(p=>p.total).filter(n=>n>0))].sort((a,b)=>a-b);
      const gains=Array(this.n).fill(0);let prev=0;this.results={};for(let i of live){this.results[i]=this.board.length===5?handScore([...this.players[i].cards,...this.board]):[]}
      for(const level of layers){
        const contrib=range(this.n).filter(i=>this.players[i].total>=level),amount=(level-prev)*contrib.length;prev=level;
        let elig=contrib.filter(i=>live.includes(i));if(!elig.length)elig=contrib; // unmatched contribution refund fallback
        let winners=elig.filter(i=>elig.every(j=>cmp(this.results[i]||[],this.results[j]||[])>=0));
        winners.sort((a,b)=>((a-this.dealer+this.n-1)%this.n)-((b-this.dealer+this.n-1)%this.n));
        let each=Math.floor(amount/winners.length),odd=amount%winners.length;
        winners.forEach((i,j)=>gains[i]+=each+(j<odd?1:0))
      }
      for(let i=0;i<this.n;i++)this.players[i].stack+=gains[i];
      this.gains=gains;this.done=true;this.turn=-1;this.message=gains.map((v,i)=>v?this.players[i].name+' +'+v:'').filter(Boolean).join(' · ');this.add('结算：'+this.message)
    }
    equity(i,iterations=40){
      const p=this.players[i],seen=new Set([...p.cards,...this.board].map(c=>c.id)),pool=standard().filter(c=>!seen.has(c.id));let acc=0,n=this.live().length-1;
      for(let t=0;t<iterations;t++){
        const deck=shuffle(pool,this.rng),b=[...this.board];while(b.length<5)b.push(deck.pop());const own=handScore([...p.cards,...b]);let lost=false,ties=1;
        for(let k=0;k<n;k++){let c=cmp(own,handScore([deck.pop(),deck.pop(),...b]));if(c<0){lost=true;break}if(c===0)ties++}
        if(!lost)acc+=1/ties;
      }return acc/iterations
    }
    bot(i=this.turn){
      const l=this.legal(i);if(!l)return;const p=this.players[i];
      let q=this.equity(i,this.difficulty==='hard'?100:this.difficulty==='easy'?18:45);
      q+=(this.rng()-.5)*(this.difficulty==='easy'?.30:.14);let need=l.call/Math.max(1,this.pot()+l.call);
      if(l.fold&&q<need+.025&&this.rng()>.12)return this.act(i,'fold');
      if(l.canRaise&&q>Math.max(.27,1/this.live().length+.13)&&this.rng()<(this.difficulty==='hard'?.64:.44)){
        let size=Math.max(l.min,Math.min(l.max,this.high+Math.round(Math.min(this.pot()*.45,p.stack*.23)/5)*5));return this.act(i,'raise',size)
      }
      return this.act(i,'call')
    }
  }
  const ddNames={single:'单张',pair:'对子',triple:'三张',triple1:'三带一',triple2:'三带二',straight:'顺子',pairs:'连对',plane:'飞机',plane1:'飞机带单',plane2:'飞机带对',four1:'四带二单',four2:'四带二对',bomb:'炸弹',rocket:'王炸'};
  const ddDeck=()=>[...standard().map(c=>({...c,r:c.r===2?15:c.r})),{id:52,r:16,s:4},{id:53,r:17,s:4}];
  const consecutive=a=>a.length>0&&a[a.length-1]<15&&a.every((v,i)=>v===a[0]+i);
  const groupRanks=cards=>{let m={};for(let c of cards)(m[c.r]??=[]).push(c);return m};
  function ddClass(cards){
    let n=cards.length;if(!n)return null;
    const m=groupRanks(cards),rs=Object.keys(m).map(Number).sort((a,b)=>a-b),of=x=>rs.filter(r=>m[r].length===x);
    const make=(type,r,len=1)=>({type,r,len,n});
    if(n===2&&rs[0]===16&&rs[1]===17)return make('rocket',17);
    if(rs.length===1)return make(['','single','pair','triple','bomb'][n],rs[0]);
    if(n===4&&of(3).length===1)return make('triple1',of(3)[0]);
    if(n===5&&of(3).length===1&&of(2).length===1)return make('triple2',of(3)[0]);
    if(n>=5&&of(1).length===n&&consecutive(rs))return make('straight',rs.at(-1),n);
    if(n>=6&&n%2===0&&of(2).length===n/2&&consecutive(rs))return make('pairs',rs.at(-1),rs.length);
    if(n>=6&&n%3===0&&of(3).length===n/3&&consecutive(rs))return make('plane',rs.at(-1),rs.length);
    // Planes: contiguous triples; wings cannot use the core ranks.
    for(const [div,type] of [[4,'plane1'],[5,'plane2']]){
      if(n%div)continue;let k=n/div;if(k<2)continue;
      for(let start=3;start+k-1<=14;start++){
        let core=range(k).map(j=>start+j);if(!core.every(r=>m[r]?.length===3))continue;
        let remain=rs.filter(r=>!core.includes(r));
        if(type==='plane1'&&sum(remain.map(r=>m[r].length))===k)return make(type,start+k-1,k);
        if(type==='plane2'&&remain.length===k&&remain.every(r=>m[r].length===2))return make(type,start+k-1,k);
      }
    }
    if(of(4).length===1&&n===6)return make('four1',of(4)[0]);
    if(of(4).length===1&&n===8&&of(2).length===2)return make('four2',of(4)[0]);
    return null
  }
  function ddBeats(a,b){
    if(!a||!a.type)return false;if(!b)return true;if(b.type==='rocket')return false;if(a.type==='rocket')return true;
    if(a.type==='bomb'&&b.type!=='bomb')return true;
    return a.type===b.type&&a.n===b.n&&a.len===b.len&&a.r>b.r
  }
  function ddCandidates(cards,prev=null){
    const m=groupRanks(cards),rs=Object.keys(m).map(Number).sort((a,b)=>a-b),out=[],keys=new Set();
    const add=a=>{let c=ddClass(a);if(ddBeats(c,prev)){let key=a.map(x=>x.id).sort((x,y)=>x-y).join(',');if(!keys.has(key)){keys.add(key);out.push({cards:a,combo:c})}}};
    const choose=(arr,k,cb,start=0,sel=[])=>{if(k===0){cb(sel);return}for(let i=start;i<=arr.length-k;i++)choose(arr,k-1,cb,i+1,[...sel,arr[i]])};
    for(let r of rs){for(let n=1;n<=Math.min(4,m[r].length);n++)add(m[r].slice(0,n));
      if(m[r].length>=3)for(let u of rs.filter(x=>x!==r)){add([...m[r].slice(0,3),m[u][0]]);if(m[u].length>=2)add([...m[r].slice(0,3),...m[u].slice(0,2)])}
      if(m[r].length===4){
        let other=cards.filter(c=>c.r!==r);choose(other,2,v=>add([...m[r],...v]));
        choose(rs.filter(x=>x!==r&&m[x].length>=2),2,v=>add([...m[r],...v.flatMap(x=>m[x].slice(0,2))]));
      }
    }
    if(m[16]&&m[17])add([m[16][0],m[17][0]]);
    for(let start=3;start<=14;start++)for(let k=1;start+k-1<=14;k++){
      let core=range(k).map(j=>start+j);
      if(k>=5&&core.every(r=>m[r]?.length))add(core.map(r=>m[r][0]));
      if(k>=3&&core.every(r=>m[r]?.length>=2))add(core.flatMap(r=>m[r].slice(0,2)));
      if(k>=2&&core.every(r=>m[r]?.length>=3)){
        let base=core.flatMap(r=>m[r].slice(0,3));add(base);
        let other=cards.filter(c=>!core.includes(c.r));
        if(k<=4&&other.length>=k)choose(other,k,v=>add([...base,...v]));
        choose(rs.filter(x=>!core.includes(x)&&m[x].length>=2),k,v=>add([...base,...v.flatMap(x=>m[x].slice(0,2))]));
      }
    }
    return out
  }
  class Landlord{
    constructor(opts={}){this.rng=opts.rng||Math.random;this.difficulty=opts.difficulty||'normal';this.round=0;this.score=[0,0,0];this.start()}
    add(t){this.log.unshift(t);this.log=this.log.slice(0,30)}
    sorted(a){return [...a].sort((x,y)=>x.r-y.r||x.s-y.s)}
    start(){this.round++;this.deck=shuffle(ddDeck(),this.rng);this.players=range(3).map(i=>({name:names[i],cards:[],action:''}));for(let j=0;j<17;j++)for(let i=0;i<3;i++)this.players[i].cards.push(this.deck.pop());this.players.forEach(p=>p.cards=this.sorted(p.cards));this.bottom=this.deck;this.phase='bid';this.turn=(this.round-1)%3;this.bidTop=0;this.bidder=-1;this.bidCount=0;this.landlord=-1;this.current=null;this.last=-1;this.passCount=0;this.mult=1;this.plays=[0,0,0];this.done=false;this.log=[];this.message='';this.add('开始叫分，最高 3 分')}
    legal(i=this.turn){if(this.done||i!==this.turn)return null;return this.phase==='bid'?{bids:[0,...range(3).map(x=>x+1).filter(x=>x>this.bidTop)]}:{pass:this.current!==null,lead:this.current===null}}
    bid(i,n){if(this.phase!=='bid'||!this.legal(i)?.bids.includes(n))return false;this.players[i].action=n?'叫 '+n+' 分':'不叫';this.add(this.players[i].name+'：'+this.players[i].action);this.bidCount++;if(n>this.bidTop){this.bidTop=n;this.bidder=i}
      if(n===3||this.bidCount>=3){if(this.bidder<0){this.start();return true}this.landlord=this.bidder;this.players[this.landlord].cards=this.sorted([...this.players[this.landlord].cards,...this.bottom]);this.phase='play';this.turn=this.landlord;this.players.forEach(p=>p.action='');this.add(this.players[this.landlord].name+' 成为地主，底分 '+this.bidTop);return true}
      this.turn=(i+1)%3;return true
    }
    play(i,ids){if(this.phase!=='play'||!this.legal(i)||!Array.isArray(ids)||new Set(ids).size!==ids.length)return false;
      if(!ids.length){if(!this.current)return false;this.players[i].action='过';this.add(this.players[i].name+'：过');this.passCount++;if(this.passCount===2){this.current=null;this.turn=this.last;this.last=-1;this.passCount=0;this.players.forEach(p=>p.action='');return true}this.turn=(i+1)%3;return true}
      let p=this.players[i],cards=p.cards.filter(c=>ids.includes(c.id)),combo=ddClass(cards);if(cards.length!==ids.length||!ddBeats(combo,this.current?.combo))return false;
      p.cards=p.cards.filter(c=>!ids.includes(c.id));p.action=ddNames[combo.type];this.current={cards,combo};this.last=i;this.passCount=0;this.plays[i]++;if(['bomb','rocket'].includes(combo.type))this.mult*=2;this.add(p.name+'：'+ddNames[combo.type]+' · '+cards.map(c=>rankName(c.r)).join(' '));
      if(!p.cards.length){this.finish(i);return true}this.turn=(i+1)%3;return true
    }
    finish(i){
      const landlordWin=i===this.landlord;
      if(landlordWin&&this.plays.every((n,j)=>j===this.landlord||n===0))this.mult*=2;
      if(!landlordWin&&this.plays[this.landlord]===1)this.mult*=2;
      const v=this.bidTop*this.mult;this.players.forEach((p,j)=>this.score[j]+=(j===this.landlord?2:-1)*(landlordWin?v:-v));
      this.done=true;this.turn=-1;this.message=(landlordWin?'地主胜利':'农民胜利')+' · '+v+' 分 × '+(landlordWin?'地主':'农民');this.add(this.message)
    }
    hint(i=this.turn){let p=this.players[i],opts=ddCandidates(p.cards,this.current?.combo||null);if(!opts.length)return [];let same=this.last!==-1&&this.landlord!==i&&this.landlord!==this.last;
      if(this.current&&same&&this.players[this.last].cards.length<=3&&!opts.some(o=>o.cards.length===p.cards.length))return [];
      const score=o=>{let {combo:c,cards:a}=o;if(a.length===p.cards.length)return 1e6;let groups=groupRanks(p.cards);let broken=sum(Object.keys(groupRanks(a)).map(r=>groups[r].length>=4&&c.type!=='bomb'?24:0));
        let power=['bomb','rocket'].includes(c.type)?45:0;
        return a.length*8-c.r*(this.current?1.4:.65)-power-broken+(c.type==='single'&&groups[c.r].length===1?5:0)
      };
      opts.sort((a,b)=>score(b)-score(a));return opts[0].cards.map(c=>c.id)
    }
    bot(i=this.turn){if(this.phase==='bid'){let p=this.players[i],m=groupRanks(p.cards);let power=(m[17]?3:0)+(m[16]?2:0)+(m[15]?.length||0)*1.3+Object.values(m).filter(x=>x.length===4).length*4+(m[14]?.length||0)*.5;let n=power>8?3:power>5.5?2:power>3.4?1:0;if(n<=this.bidTop)n=0;return this.bid(i,n)}
      let ids=this.hint(i);if(this.difficulty==='easy'&&this.current&&this.rng()<.12&&ids.length<this.players[i].cards.length)ids=[];return this.play(i,ids)
    }
  }
  // Japanese mahjong: 34 tile types, four physical copies each.
  const tType=x=>typeof x==='number'?x:x.t;
  const tileDeck=()=>range(136).map(id=>({id,t:Math.floor(id/4),red:[16,52,88].includes(id)}));
  const honors=['東','南','西','北','白','發','中'];
  const tileName=t=>t>=27?honors[t-27]:String(t%9+1)+['萬','筒','索'][Math.floor(t/9)];
  const ends=[0,8,9,17,18,26,27,28,29,30,31,32,33];
  const terminal=t=>ends.includes(t);
  const simple=t=>!terminal(t);
  const isSeq=(a,b,c)=>a<27&&a%9<=6&&b===a+1&&c===a+2;
  const counts=tiles=>{let c=Array(34).fill(0);for(let x of tiles)c[tType(x)]++;return c};
  const shCache=new Map();
  function shanten(c,open=0){
    const key=c.join('')+'|'+open;if(shCache.has(key))return shCache.get(key);
    let best=8;
    function rec(i,m,t,p){
      while(i<34&&!c[i])i++;
      if(i===34){best=Math.min(best,8-2*m-Math.min(t,4-m)-p);return}
      if(m===4){let pairs=0;for(let j=i;j<34;j++)if(c[j]>=2)pairs++;best=Math.min(best,-(p||pairs?1:0));return}
      if(c[i]>=3){c[i]-=3;rec(i,m+1,t,p);c[i]+=3}
      if(i<27&&i%9<=6&&c[i+1]&&c[i+2]){c[i]--;c[i+1]--;c[i+2]--;rec(i,m+1,t,p);c[i]++;c[i+1]++;c[i+2]++}
      if(c[i]>=2){c[i]-=2;if(!p)rec(i,m,t,1);if(t<4-m)rec(i,m,t+1,p);c[i]+=2}
      if(i<27&&t<4-m)for(let d=1;d<=2;d++)if(i%9+d<9&&c[i+d]){c[i]--;c[i+d]--;rec(i,m,t+1,p);c[i]++;c[i+d]++}
      c[i]--;rec(i,m,t,p);c[i]++;
    }
    rec(0,open,0,0);
    if(!open){let u=c.filter(n=>n>0).length,p=c.filter(n=>n>=2).length;best=Math.min(best,6-p+Math.max(0,7-u));let k=ends.filter(t=>c[t]>0).length;best=Math.min(best,13-k-(ends.some(t=>c[t]>=2)?1:0))}
    if(shCache.size>45000)shCache.clear();shCache.set(key,best);return best
  }
  function shapes(c,open=0){
    if(sum(c)!==(4-open)*3+2)return [];
    const out=[];
    if(!open){
      if(c.filter(n=>n===2).length===7)out.push({special:'pairs'});
      if(ends.every(t=>c[t]>0)&&ends.some(t=>c[t]>=2)&&c.every((n,t)=>!n||terminal(t)))out.push({special:'kokushi'})
    }
    for(let pair=0;pair<34;pair++)if(c[pair]>=2){
      c[pair]-=2;
      function go(gs){
        let i=c.findIndex(x=>x>0);if(i<0){if(gs.length===4-open)out.push({pair,gs:[...gs]});return}if(gs.length>=4-open)return;
        if(c[i]>=3){c[i]-=3;go([...gs,{kind:'trip',t:i,open:false}]);c[i]+=3}
        if(i<27&&i%9<=6&&c[i+1]&&c[i+2]){c[i]--;c[i+1]--;c[i+2]--;go([...gs,{kind:'seq',t:i,open:false}]);c[i]++;c[i+1]++;c[i+2]++}
      }
      go([]);c[pair]+=2
    }
    return out
  }
  const nextDora=t=>t<27?Math.floor(t/9)*9+(t%9+1)%9:t<31?27+(t-27+1)%4:31+(t-31+1)%3;
  const ceil100=x=>Math.ceil(x/100)*100;
  function scoreMah(hand,melds,win,ctx={}){
    const c=counts(hand),all=[...hand,...melds.flatMap(m=>m.tiles)],ts=all.map(tType),closed=melds.every(m=>!m.open),w=tType(win),sc=[];
    for(const shape of shapes(c,melds.length)){
      const normal=shape.gs!==undefined,gs=normal?[...shape.gs,...melds.map(m=>({kind:m.kind,t:m.t,open:m.open,kan:m.kan}))]:[];
      // Score separately for each plausible allocation of the winning tile to a concealed group.
      const roles=normal?[...(shape.pair===w?[{kind:'pair'}]:[]),...shape.gs.filter(g=>g.kind==='trip'?g.t===w:w>=g.t&&w<=g.t+2).map(g=>({...g}))]:[{}];
      for(const role of roles){
        let yaku=[],yakuman=0;const add=(n,h)=>yaku.push({name:n,han:h}),max=n=>{yakuman++;add(n,13)};
        const trips=gs.filter(g=>g.kind==='trip'),seqs=gs.filter(g=>g.kind==='seq'),valuePair=normal?[31,32,33,ctx.seat??27,ctx.wind??27].filter(x=>x===shape.pair).length:0;
        const wait=role.kind==='pair'?2:role.kind==='seq'&&(w===role.t+1||(role.t%9===0&&w===role.t+2)||(role.t%9===6&&w===role.t))?2:0;
        const openTrip=g=>g.open||(!ctx.tsumo&&role.kind==='trip'&&g.t===role.t);
        if(shape.special==='kokushi')max('国士无双');
        if(trips.filter(g=>g.t>=31).length===3)max('大三元');
        if(trips.filter(g=>g.t>=27&&g.t<=30).length===4)max('大四喜');
        if(trips.filter(g=>g.t>=27&&g.t<=30).length===3&&shape.pair>=27&&shape.pair<=30)max('小四喜');
        if(ts.every(t=>t>=27))max('字一色');
        if(ts.every(t=>t<27&&terminal(t)))max('清老头');
        if(trips.length===4&&trips.every(g=>!openTrip(g)))max('四暗刻');
        if(gs.filter(g=>g.kan).length===4)max('四杠子');
        if(!yakuman){
          if(ctx.riichi&&closed)add('立直',1);
          if(ctx.ippatsu&&ctx.riichi)add('一发',1);
          if(ctx.tsumo&&closed)add('门前清自摸和',1);
          if(ctx.rinshan&&ctx.tsumo)add('岭上开花',1);
          if(ctx.last&&!ctx.rinshan)add(ctx.tsumo?'海底摸月':'河底捞鱼',1);
          if(ts.every(simple))add('断幺九',1);
          if(shape.special==='pairs')add('七对子',2);
          if(normal){
            for(const g of trips){if(g.t>=31)add('役牌·'+tileName(g.t),1);if(g.t===ctx.seat)add('自风·'+tileName(g.t),1);if(g.t===ctx.wind)add('场风·'+tileName(g.t),1)}
            if(closed&&seqs.length===4&&!valuePair&&!wait&&role.kind==='seq')add('平和',1);
            if(closed){const n=sum(Object.values(groupRanks(seqs.map(g=>({r:g.t})))).map(a=>Math.floor(a.length/2)));if(n>=2)add('二杯口',3);else if(n===1)add('一杯口',1)}
            if(trips.length===4)add('对对和',2);
            if(trips.filter(g=>!openTrip(g)).length>=3)add('三暗刻',2);
            if(gs.filter(g=>g.kan).length>=3)add('三杠子',2);
            if(trips.filter(g=>g.t>=31).length===2&&shape.pair>=31)add('小三元',2);
            if(range(7).some(k=>[0,9,18].every(s=>seqs.some(g=>g.t===s+k))))add('三色同顺',closed?2:1);
            if(range(9).some(k=>[0,9,18].every(s=>trips.some(g=>g.t===s+k))))add('三色同刻',2);
            if([0,9,18].some(s=>[0,3,6].every(k=>seqs.some(g=>g.t===s+k))))add('一气通贯',closed?2:1);
            const outside=terminal(shape.pair)&&gs.every(g=>g.kind==='trip'?terminal(g.t):g.t%9===0||g.t%9===6);
            if(outside&&seqs.length>0)add(ts.some(t=>t>=27)?'混全带幺九':'纯全带幺九',ts.some(t=>t>=27)?(closed?2:1):(closed?3:2));
          }
          if(ts.every(terminal))add('混老头',2);
          let suits=new Set(ts.filter(t=>t<27).map(t=>Math.floor(t/9)));if(suits.size===1)add(ts.some(t=>t>=27)?'混一色':'清一色',ts.some(t=>t>=27)?(closed?3:2):(closed?6:5));
          if(!yaku.length)continue; // dora alone never qualifies.
          let d=sum((ctx.dora||[]).map(t=>ts.filter(x=>x===t).length));if(d)add('宝牌',d);
          let red=all.filter(x=>typeof x==='object'&&x.red).length;if(red)add('赤宝牌',red);
          if(ctx.riichi){let ura=sum((ctx.ura||[]).map(t=>ts.filter(x=>x===t).length));if(ura)add('里宝牌',ura)}
        }
        let han=sum(yaku.map(y=>y.han)),fu=20;
        if(shape.special==='pairs')fu=25;
        else if(normal){
          const pinfu=yaku.some(x=>x.name==='平和');if(pinfu&&ctx.tsumo)fu=20;
          else{fu+=wait+valuePair*2+(ctx.tsumo?2:closed?10:0);for(let g of trips){let v=g.kan?8:2;if(!openTrip(g))v*=2;if(terminal(g.t))v*=2;fu+=v}fu=Math.max(30,Math.ceil(fu/10)*10)}
        }
        let base=yakuman?8000*yakuman:han>=13?8000:han>=11?6000:han>=8?4000:han>=6?3000:han>=5?2000:Math.min(2000,fu*2**(han+2));
        const dealer=ctx.seat===27,ron=ceil100(base*(dealer?6:4)),tsumo=[ceil100(base*(dealer?2:1)),ceil100(base*2)];
        sc.push({yaku,han,fu,base,ron,tsumo,yakuman})
      }
    }
    return sc.sort((a,b)=>b.base-a.base||b.han-a.han)[0]||null
  }
  class Mahjong{
    constructor(opts={}){this.rng=opts.rng||Math.random;this.difficulty=opts.difficulty||'normal';this.scores=[25000,25000,25000,25000];this.round=-1;this.sticks=0;this.start()}
    add(t){this.log.unshift(t);this.log=this.log.slice(0,40)}
    start(){
      this.round++;if(this.round>=4||this.scores.some(s=>s<0)){this.round=0;this.scores=[25000,25000,25000,25000];this.sticks=0}
      this.dealer=this.round;this.wind=27;this.wall=shuffle(tileDeck(),this.rng);this.dead=this.wall.splice(-14);this.kanCount=0;
      this.players=range(4).map(i=>({name:names[i],hand:[],melds:[],river:[],riichi:false,ippatsu:false,tempFuri:false,riichiFuri:false,drawn:null,rinshan:false}));
      for(let k=0;k<13;k++)for(let i=0;i<4;i++)this.players[i].hand.push(this.wall.pop());
      this.done=false;this.phase='draw';this.turn=this.dealer;this.log=[];this.result=null;this.offer=null;this.message='';this.first=true;this.draw(this.dealer)
    }
    seat(i){return 27+(i-this.dealer+4)%4}
    indicators(){return range(this.kanCount+1).map(k=>this.dead[4+2*k])}
    ctx(i,tsumo){let p=this.players[i];return {seat:this.seat(i),wind:this.wind,tsumo,riichi:p.riichi,ippatsu:p.ippatsu,rinshan:p.rinshan,last:this.wall.length===0,dora:this.indicators().map(x=>nextDora(x.t)),ura:range(this.kanCount+1).map(k=>nextDora(this.dead[5+2*k].t))}}
    score(i,t,tsumo){let p=this.players[i];return scoreMah(tsumo?p.hand:[...p.hand,t],p.melds,t,this.ctx(i,tsumo))}
    waits(i){let p=this.players[i],c=counts(p.hand);return range(34).filter(t=>{if(c[t]>=4)return false;c[t]++;let ok=shapes(c,p.melds.length).length>0;c[t]--;return ok})}
    furiten(i){let p=this.players[i];return p.tempFuri||p.riichiFuri||this.waits(i).some(t=>p.river.some(x=>x.t===t))}
    ron(i,t){return !this.furiten(i)?this.score(i,t,false):null}
    draw(i,rinshan=false){
      if(!this.wall.length&&!rinshan){this.exhaust();return}
      const p=this.players[i];if(!p.riichi)p.tempFuri=false;p.rinshan=rinshan;
      let t=rinshan?this.dead[this.kanCount-1]:this.wall.pop();
      if(rinshan)this.wall.pop();
      p.hand.push(t);p.drawn=t.id;this.turn=i;this.phase='discard';this.offer=null;
    }
    concealed(i){return this.players[i].melds.every(m=>!m.open)}
    riichiTiles(i){let p=this.players[i];if(p.riichi||!this.concealed(i)||this.scores[i]<1000||this.wall.length<4||p.drawn===null)return [];
      let c=counts(p.hand),types=range(34).filter(t=>{if(!c[t])return false;c[t]--;let ok=shanten(c,p.melds.length)===0;c[t]++;return ok});return p.hand.filter(x=>types.includes(x.t)).map(x=>x.id)
    }
    legal(){
      if(this.done)return null;if(this.phase==='offer')return this.offer;
      const i=this.turn,p=this.players[i],c=counts(p.hand);
      return {discard:p.riichi?[p.drawn]:p.hand.map(x=>x.id),riichi:this.riichiTiles(i),tsumo:p.drawn!==null?this.score(i,p.hand.find(x=>x.id===p.drawn),true):null,
        kan:!p.riichi&&p.drawn!==null&&this.kanCount<4&&this.wall.length>0?range(34).filter(t=>c[t]===4):[]}
    }
    discard(i,id,riichi=false){
      if(this.phase!=='discard'||this.turn!==i)return false;let l=this.legal(),p=this.players[i];if(!l.discard.includes(id)||(riichi&&!l.riichi.includes(id)))return false;
      if(p.ippatsu)p.ippatsu=false;
      if(riichi){p.riichi=true;p.ippatsu=true;this.scores[i]-=1000;this.sticks++;this.add(p.name+' 宣布立直')}
      const t=p.hand.find(x=>x.id===id);p.hand=p.hand.filter(x=>x.id!==id);p.river.push({...t,riichi});p.drawn=null;p.rinshan=false;this.add(p.name+' 打 '+tileName(t.t));
      this.resolveDiscard(i,t);return true
    }
    calls(i,t,from){
      if(this.players[i].riichi||!this.wall.length)return [];const p=this.players[i],c=counts(p.hand),opts=[];
      if(c[t.t]>=2)opts.push({kind:'pon',types:[t.t,t.t]});
      if(c[t.t]>=3&&this.kanCount<4)opts.push({kind:'kan',types:[t.t,t.t,t.t]});
      if(i===(from+1)%4&&t.t<27)for(let a=t.t-2;a<=t.t;a++){if(a<0||a%9>6||Math.floor(a/9)!==Math.floor(t.t/9))continue;let types=[a,a+1,a+2].filter(x=>x!==t.t);if(types.every(x=>c[x]>0))opts.push({kind:'chi',types})}
      return opts
    }
    resolveDiscard(from,t,skipHuman=false,ronList=null){
      const order=range(3).map(j=>(from+j+1)%4);
      let winners=ronList||order.filter(i=>this.ron(i,t)).map(i=>({i,score:this.ron(i,t)}));
      let humanRon=winners.find(w=>w.i===0);
      if(humanRon&&!skipHuman){this.phase='offer';this.turn=0;this.offer={type:'ron',from,t,score:humanRon.score,winners};return}
      if(winners.length){this.win(winners,t,from);return}
      const all=order.flatMap(i=>this.calls(i,t,from).map(call=>({i,call})));
      const human=all.filter(x=>x.i===0).map(x=>x.call);
      if(human.length&&!skipHuman){
        // Other bots' higher-priority calls are respected if selected after the human decision.
        this.phase='offer';this.turn=0;this.offer={type:'call',from,t,options:human};return
      }
      this.botCalls(from,t,all.filter(x=>x.i!==0))
    }
    botCalls(from,t,all){
      const selected=all.filter(({i,call})=>{
        const p=this.players[i],value=t.t>=31||t.t===this.seat(i)||t.t===this.wind;
        // With no visible yaku, remain closed unless all tiles are simples.
        if(!(call.kind!=='chi'&&value)&&![...p.hand,...p.melds.flatMap(m=>m.tiles),t].every(x=>simple(x.t)))return false;
        const c=counts(p.hand),before=shanten(c,p.melds.length);for(let x of call.types)c[x]--;return shanten(c,p.melds.length+1)<before
      }).sort((a,b)=>(b.call.kind==='chi'?0:1)-(a.call.kind==='chi'?0:1));
      if(selected.length){let {i,call}=selected[0];this.acceptCall(i,from,t,call);return}
      this.draw((from+1)%4)
    }
    respond(choice){
      if(this.phase!=='offer')return false;let o=this.offer;this.offer=null;
      if(o.type==='ron'){
        if(choice==='ron'){this.win(o.winners,o.t,o.from);return true}
        if(choice!=='pass'){this.offer=o;return false}let p=this.players[0];p.tempFuri=true;if(p.riichi)p.riichiFuri=true;
        let others=o.winners.filter(w=>w.i!==0);if(others.length)this.win(others,o.t,o.from);else this.resolveDiscard(o.from,o.t,true,[]);return true
      }
      if(choice==='pass'){this.resolveDiscard(o.from,o.t,true,[]);return true}
      const call=o.options[choice];if(!call){this.offer=o;return false}
      // Pon/kan priority over chi. If bot chooses a qualifying higher-priority call, it wins.
      if(call.kind==='chi'){let order=range(3).map(j=>(o.from+j+1)%4).filter(i=>i!==0);let candidates=order.flatMap(i=>this.calls(i,o.t,o.from).filter(x=>x.kind!=='chi').map(call=>({i,call})));
        if(candidates.length){let qualifying=candidates.filter(({i,call})=>{let p=this.players[i],c=counts(p.hand),before=shanten(c,p.melds.length);if(!(o.t.t>=31||o.t.t===this.seat(i)||o.t.t===this.wind)&&![...p.hand,o.t].every(x=>simple(x.t)))return false;for(let t of call.types)c[t]--;return shanten(c,p.melds.length+1)<before});if(qualifying.length){let a=qualifying[0];this.acceptCall(a.i,o.from,o.t,a.call);return true}}
      }
      this.acceptCall(0,o.from,o.t,call);return true
    }
    acceptCall(i,from,t,call){
      let p=this.players[i],tiles=[t];for(let ty of call.types){let a=p.hand.find(x=>x.t===ty);tiles.push(a);p.hand=p.hand.filter(x=>x.id!==a.id)}
      p.melds.push({kind:call.kind==='chi'?'seq':'trip',t:Math.min(...tiles.map(x=>x.t)),tiles,open:true,kan:call.kind==='kan',from});this.players[from].river.at(-1).called=true;this.players.forEach(x=>x.ippatsu=false);this.add(p.name+'：'+({chi:'吃',pon:'碰',kan:'明杠'}[call.kind])+' '+tileName(t.t));p.drawn=null;this.turn=i;this.phase='discard';this.offer=null;
      if(call.kind==='kan'){this.kanCount++;this.draw(i,true)}
    }
    ankan(i,t){let l=this.legal();if(this.phase!=='discard'||this.turn!==i||!l.kan.includes(t))return false;let p=this.players[i],tiles=p.hand.filter(x=>x.t===t);p.hand=p.hand.filter(x=>x.t!==t);p.melds.push({kind:'trip',t,tiles,open:false,kan:true});this.players.forEach(x=>x.ippatsu=false);this.add(p.name+' 暗杠 '+tileName(t));this.kanCount++;this.draw(i,true);return true}
    tsumo(i){if(this.phase!=='discard'||this.turn!==i)return false;let score=this.legal().tsumo;if(!score)return false;let t=this.players[i].hand.find(x=>x.id===this.players[i].drawn);this.win([{i,score}],t,null);return true}
    win(winners,t,from){
      let delta=[0,0,0,0];
      for(let {i,score:s} of winners){
        if(from!==null){delta[from]-=s.ron;delta[i]+=s.ron}
        else for(let j=0;j<4;j++)if(j!==i){let pay=this.seat(i)===27?s.tsumo[1]:this.seat(j)===27?s.tsumo[1]:s.tsumo[0];delta[j]-=pay;delta[i]+=pay}
      }
      if(this.sticks){delta[winners[0].i]+=this.sticks*1000;this.sticks=0}
      this.scores=this.scores.map((v,i)=>v+delta[i]);this.done=true;this.phase='done';this.turn=-1;this.offer=null;this.result={winners,t,delta,from};this.message=winners.map(w=>this.players[w.i].name+' '+(from===null?'自摸':'荣和')+' · '+w.score.han+'番 '+w.score.fu+'符').join(' / ');this.add(this.message)
    }
    exhaust(){let tenpai=range(4).filter(i=>this.waits(i).length>0),delta=[0,0,0,0];if(tenpai.length&&tenpai.length<4){for(let i=0;i<4;i++)delta[i]=tenpai.includes(i)?3000/tenpai.length:-3000/(4-tenpai.length)}
      this.scores=this.scores.map((v,i)=>v+delta[i]);this.done=true;this.phase='done';this.turn=-1;this.offer=null;this.result={delta,tenpai};this.message='荒牌流局 · '+tenpai.length+' 人听牌';this.add(this.message)}
    hint(i=this.turn){
      let p=this.players[i];if(p.riichi)return p.drawn;
      const c=counts(p.hand),vis=counts([...this.players.flatMap(x=>x.river.filter(t=>!t.called)),...this.players.flatMap(x=>x.melds.flatMap(m=>m.tiles)),...this.indicators(),...p.hand]);
      let best=-Infinity,id=p.hand[0]?.id;
      for(let t=0;t<34;t++)if(c[t]){c[t]--;let sh=shanten(c,p.melds.length),quality=0;
        // Estimate usefulness by connected ranks plus exact effective tiles when in tenpai.
        if(sh===0){for(let u=0;u<34;u++)if(c[u]<4&&vis[u]<4){c[u]++;if(shapes(c,p.melds.length).length)quality+=(4-vis[u])*3;c[u]--}}
        else{for(let u=0;u<34;u++)if(c[u]){if(c[u]>1)quality+=3;for(let d=1;d<=2;d++)if(u<27&&u%9+d<=8&&c[u+d])quality+=d===1?2:1}}
        let safe=this.players.some((x,j)=>j!==i&&x.riichi&&x.river.some(y=>y.t===t))?3:0;
        let v=-100*sh+quality+(terminal(t)?1:0)+safe-(this.indicators().some(x=>nextDora(x.t)===t)?6:0);
        c[t]++;let tile=p.hand.filter(x=>x.t===t).sort((a,b)=>Number(a.red)-Number(b.red))[0];if(tile.red)v-=3;
        if(v>best){best=v;id=tile.id}
      }return id
    }
    bot(i=this.turn){
      if(this.phase==='offer'){return this.respond(this.offer.type==='ron'?'ron':'pass')}
      let l=this.legal();if(l.tsumo)return this.tsumo(i);if(l.kan.length&&this.rng()<.3)return this.ankan(i,l.kan[0]);let id=this.hint(i);
      if(this.difficulty==='easy'&&!this.players[i].riichi&&this.rng()<.11)id=pick(l.discard,this.rng);
      return this.discard(i,id,l.riichi.includes(id)&&this.rng()<.88)
    }
  }
  return {Poker,Landlord,Mahjong,handScore,pokerNames,ddClass,ddBeats,ddCandidates,ddNames,ddDeck,tileDeck,tileName,shanten,shapes,scoreMah,counts,rankName,shuffle,cmp};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Game;
