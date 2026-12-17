import urllib.request,json,concurrent.futures,pathlib
root=pathlib.Path('public/assets')
items={'frieren':('anime',52991),'onepiece':('anime',21),'demonslayer':('anime',38000),'naruto':('anime',1735),'berserk':('manga',2),'witchhat':('manga',100035),'spirited':('anime',199),'yourname':('anime',32281)}
def fetch(name,item):
 try:
  with urllib.request.urlopen('https://api.jikan.moe/v4/%s/%s'%item,timeout=30) as r: data=json.load(r)
  url=data['data']['images']['jpg']['large_image_url']
  with urllib.request.urlopen(url,timeout=30) as r:root.joinpath(name+'.jpg').write_bytes(r.read())
  return name+' saved'
 except Exception as e:return name+': '+str(e)
for name,item in items.items():print(fetch(name,item),flush=True)
for name,isbn in [('kafka','9780099458326'),('pride','9780141439518'),('alice','9780141321073')]:
 try:
  with urllib.request.urlopen('https://covers.openlibrary.org/b/isbn/'+isbn+'-L.jpg',timeout=40) as r:root.joinpath(name+'.jpg').write_bytes(r.read())
  print(name+' saved',flush=True)
 except Exception as e:print(name,str(e),flush=True)
for name,gid in [('alice',11),('pride',1342)]:
 try:
  with urllib.request.urlopen('https://www.gutenberg.org/cache/epub/'+str(gid)+'/pg'+str(gid)+'.txt',timeout=30) as r:root.joinpath(name+'.txt').write_bytes(r.read())
  print(name+' text saved',flush=True)
 except Exception as e:print(name,str(e),flush=True)
