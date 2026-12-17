import urllib.request,concurrent.futures,pathlib
items={'frieren':'anime/1015/138006l.jpg','onepiece':'anime/6/73245l.jpg','demonslayer':'anime/1286/99889l.jpg','naruto':'anime/5/17407l.jpg','berserk':'manga/1/157897l.jpg','witchhat':'manga/3/190873l.jpg','spirited':'anime/6/79597l.jpg','yourname':'anime/5/87048l.jpg'}
def fetch(k,p):
 try:
  req=urllib.request.Request('https://cdn.myanimelist.net/images/'+p,headers={'User-Agent':'Mozilla/5.0'})
  with urllib.request.urlopen(req,timeout=30) as r:pathlib.Path('public/assets/'+k+'.jpg').write_bytes(r.read())
  return k+' saved'
 except Exception as e:return k+': '+str(e)
with concurrent.futures.ThreadPoolExecutor(max_workers=5) as ex:
 for result in ex.map(lambda kv:fetch(*kv),items.items()):print(result,flush=True)
