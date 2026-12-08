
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
