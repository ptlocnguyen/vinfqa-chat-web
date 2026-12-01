const items=[['Chat','./index.html'],['Lab','./research.html'],['Models','./models.html'],['Admin','./admin.html']];
const isLab=document.body.classList.contains('research-page');
const host=isLab?document.querySelector('.research-nav'):document.querySelector('.sidebar');
if(host){
  const nav=isLab?host:document.createElement('nav');
  nav.classList.add('platform-nav');
  nav.setAttribute('aria-label','Điều hướng nền tảng');
  nav.replaceChildren();
  for(const [label,href] of items){
    const a=document.createElement('a');a.href=href;a.textContent=label;
    if((isLab?'Lab':'Chat')===label)a.setAttribute('aria-current','page');
    nav.append(a);
  }
  if(!isLab){
    host.querySelector('.new-chat')?.after(nav);
  }
}
