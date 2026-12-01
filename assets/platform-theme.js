const key='vinfqa.theme';
const button=document.getElementById('platformTheme');
function sync(){
  const light=document.documentElement.classList.contains('theme-light');
  button.textContent=light?'Chế độ tối':'Chế độ sáng';
  button.setAttribute('aria-label',button.textContent);
}
try{document.documentElement.classList.toggle('theme-light',localStorage.getItem(key)==='light');}catch{}
sync();
button.addEventListener('click',()=>{
  document.documentElement.classList.toggle('theme-light');
  try{localStorage.setItem(key,document.documentElement.classList.contains('theme-light')?'light':'dark');}catch{}
  sync();
});
