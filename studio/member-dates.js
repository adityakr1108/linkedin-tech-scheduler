// Each member can keep one post per calendar day, including published posts.
export function firstAvailableDay(month,today,posts){
  const occupied=new Set(posts.map(p=>p.day));
  const first=month===today.slice(0,7)?today:month+'-01';
  const date=new Date(first+'T00:00:00Z');
  while(date.toISOString().slice(0,7)===month){
    const day=date.toISOString().slice(0,10);
    if(!occupied.has(day))return day;
    date.setUTCDate(date.getUTCDate()+1);
  }
  return null;
}
export function nextMonth(month){
  const date=new Date(month+'-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth()+1);
  return date.toISOString().slice(0,7);
}
