
(function(){
  var chips=document.querySelectorAll('.chip[data-kind]');
  var q=document.getElementById('q');
  var cards=document.querySelectorAll('.card[data-kind]');
  var groups=document.querySelectorAll('.tl-group');
  var kind='all';
  function apply(){
    var kw=(q&&q.value||'').trim().toLowerCase();
    var shown={};
    cards.forEach(function(c){
      var ok=(kind==='all'||c.dataset.kind===kind);
      if(ok&&kw){
        ok=(c.dataset.text||'').indexOf(kw)>-1;
      }
      c.style.display=ok?'':'none';
      if(ok){shown[c.dataset.month]=true;}
    });
    groups.forEach(function(g){
      g.style.display=shown[g.dataset.month]?'':'none';
    });
  }
  chips.forEach(function(b){
    b.addEventListener('click',function(){
      chips.forEach(function(x){x.classList.remove('on');});
      b.classList.add('on');
      kind=b.dataset.kind;
      apply();
    });
  });
  if(q){q.addEventListener('input',apply);}
})();

/* ---- v3: 顶栏滚动收缩 + 阅读进度 ---- */
(function(){
  var n=document.querySelector('.gnav');if(!n)return;
  var p=n.querySelector('.gprog');
  function s(){
    var y=window.scrollY||document.documentElement.scrollTop||0;
    n.classList.toggle('scrolled',y>8);
    if(p){var h=document.documentElement.scrollHeight-window.innerHeight;
      p.style.width=(h>0?Math.min(100,y/h*100):0)+'%';}
  }
  s();addEventListener('scroll',s,{passive:true});addEventListener('resize',s);
})();
/* ---- v3: 卡片鼠标跟随聚光 ---- */
(function(){
  if(!window.matchMedia||!matchMedia('(hover:hover)').matches)return;
  document.addEventListener('pointermove',function(e){
    var t=e.target&&e.target.closest?e.target.closest('.card,.latest-card'):null;
    if(!t)return;
    var r=t.getBoundingClientRect();
    t.style.setProperty('--mx',((e.clientX-r.left)/r.width*100).toFixed(1)+'%');
    t.style.setProperty('--my',((e.clientY-r.top)/r.height*100).toFixed(1)+'%');
  },{passive:true});
})();
