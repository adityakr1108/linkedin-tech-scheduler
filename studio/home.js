const controls=document.querySelector('.demo-controls');
const buttons=[...controls.querySelectorAll('button')];

function showPreview(button){
  for(const item of buttons){
    const active=item===button;
    item.setAttribute('aria-pressed',String(active));
    document.getElementById(item.getAttribute('aria-controls')).hidden=!active;
  }
}

controls.hidden=false;
for(const button of buttons)button.addEventListener('click',()=>showPreview(button));

if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&'IntersectionObserver' in window){
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(!entry.isIntersecting)continue;
      entry.target.classList.add('arrive');
      observer.unobserve(entry.target);
    }
  },{threshold:.1});
  for(const section of document.querySelectorAll('.workflow, .feature-grid, .question-list, .final-section'))observer.observe(section);
}
