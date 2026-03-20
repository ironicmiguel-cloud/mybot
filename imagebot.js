const Bot = require('node-telegram-bot-api');
const cld = require('cloudinary').v2;
const https = require('https');
const fs = require('fs');
const Jimp = require('jimp');
const http = require('http');

const TOKEN = '8636128328:AAH7ktsRmyVD4q08CoVu7UNz31qtXNgcvB4';
cld.config({cloud_name:'dmpf8glxl',api_key:'775196222525838',api_secret:'6Igm1SE2CCPnN0dPZQw_B7I4Pgo'});
const bot = new Bot(TOKEN,{polling:true});
const userState={};
const stats={};

http.createServer((req,res)=>res.end('ok')).listen(process.env.PORT||3000);

function getStats(id){if(!stats[id])stats[id]={count:0,size:0};return stats[id];}

function dlFile(url,dest){
  return new Promise((r,rej)=>{
    const w=fs.createWriteStream(dest);
    https.get(url,res=>{res.pipe(w);w.on('finish',r);}).on('error',rej);
  });
}

async function whiteScore(p){
  try{
    const img=await Jimp.read(p);
    let w=0,t=0;
    img.scan(0,0,img.bitmap.width,img.bitmap.height,function(x,y,i){
      const r=this.bitmap.data[i],g=this.bitmap.data[i+1],b=this.bitmap.data[i+2];
      if(r>220&&g>220&&b>220)w++;
      t++;
    });
    return w/t;
  }catch(e){return 0;}
}

bot.onText(/\/start/,msg=>{
  userState[msg.chat.id]={folder:'my_images'};
  bot.sendMessage(msg.chat.id,'Hey Darling!\nSend images, I auto-detect white bg and make it 1!\n\n/folder - Set folder\n/album - Set album\n/delete - Delete image\n/stats - Your stats');
});

bot.onText(/\/stats/,msg=>{
  const s=getStats(msg.chat.id);
  bot.sendMessage(msg.chat.id,'Images: '+s.count+'\nSize: '+(s.size/1024/1024).toFixed(2)+' MB');
});

bot.onText(/\/folder/,msg=>{
  userState[msg.chat.id]={...(userState[msg.chat.id]||{}),waitFolder:true};
  bot.sendMessage(msg.chat.id,'Type folder name:');
});

bot.onText(/\/album (.+)/,(msg,m)=>{
  userState[msg.chat.id]={...(userState[msg.chat.id]||{}),folder:'albums/'+m[1].trim()};
  bot.sendMessage(msg.chat.id,'Album set: '+m[1].trim());
});

bot.onText(/\/album$/,msg=>{
  bot.sendMessage(msg.chat.id,'Usage: /album vacation');
});

bot.onText(/\/delete/,msg=>{
  userState[msg.chat.id]={...(userState[msg.chat.id]||{}),waitDelete:true};
  bot.sendMessage(msg.chat.id,'Paste Cloudinary URL to delete:');
});

const groups={};

bot.on('message',async msg=>{
  const id=msg.chat.id;
  const state=userState[id]||{folder:'my_images'};

  if(msg.text&&state.waitFolder&&!msg.text.startsWith('/')){
    userState[id]={...state,folder:msg.text.trim(),waitFolder:false};
    bot.sendMessage(id,'Folder set: '+msg.text.trim());
    return;
  }

  if(msg.text&&state.waitDelete&&!msg.text.startsWith('/')){
    userState[id]={...state,waitDelete:false};
    try{
      const u=msg.text.trim();
      const pts=u.split('/');
      await cld.uploader.destroy(pts[pts.length-2]+'/'+pts[pts.length-1].split('.')[0]);
      bot.sendMessage(id,'Deleted!');
    }catch(e){bot.sendMessage(id,'Failed to delete.');}
    return;
  }

  if(!msg.photo)return;

  const gid=msg.media_group_id||('s'+msg.message_id);
  if(!groups[gid]){
    groups[gid]=[];
    setTimeout(async()=>{
      const photos=groups[gid];
      delete groups[gid];
      bot.sendMessage(id,'Scanning '+photos.length+' image(s) for white background...');

      const files=[];
      for(let i=0;i<photos.length;i++){
        try{
          const f=await bot.getFile(photos[i].file_id);
          const p=photos[i].file_id+'.jpg';
          await dlFile('https://api.telegram.org/file/bot'+TOKEN+'/'+f.file_path,p);
          files.push({path:p,score:0});
        }catch(e){files.push(null);}
      }

      for(let i=0;i<files.length;i++){
        if(files[i])files[i].score=await whiteScore(files[i].path);
      }

      let mi=-1,ms=0;
      for(let i=0;i<files.length;i++){
        if(files[i]&&files[i].score>ms){ms=files[i].score;mi=i;}
      }

      const sorted=[];
      const hasWb=mi>=0&&ms>0.4;
      if(hasWb){
        sorted.push(files[mi]);
        for(let i=0;i<files.length;i++){if(i!==mi&&files[i])sorted.push(files[i]);}
      }else{
        for(let i=0;i<files.length;i++){if(files[i])sorted.push(files[i]);}
      }

      bot.sendMessage(id,hasWb?'White bg found! Moved to #1':'No white bg found. Numbering as received.');

      const results=[];
      for(let i=0;i<sorted.length;i++){
        try{
          const sz=fs.statSync(sorted[i].path).size;
          const u=await cld.uploader.upload(sorted[i].path,{
            folder:state.folder||'my_images',
            public_id:Date.now()+'_'+(i+1),
            format:'webp',
            transformation:[{quality:'auto',width:1920,crop:'limit'}]
          });
          fs.unlinkSync(sorted[i].path);
          getStats(id).count++;
          getStats(id).size+=sz;
          results.push((i+1)+'. '+u.secure_url);
        }catch(e){
          if(sorted[i]&&fs.existsSync(sorted[i].path))fs.unlinkSync(sorted[i].path);
          results.push((i+1)+'. Failed');
        }
      }
      bot.sendMessage(id,'Done!\n\n'+results.join('\n'));
    },2000);
  }
  groups[gid].push(msg.photo.at(-1));
});

console.log('Running');
