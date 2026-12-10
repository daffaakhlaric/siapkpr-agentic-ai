
export function WorkflowSteps({steps,current,onSelect,disabled=false,canSelect,label='Tahapan proses'}:{steps:readonly string[];current:number;onSelect?:(index:number)=>void;disabled?:boolean;canSelect?:(index:number)=>boolean;label?:string}){
 return <nav className="ds-steps" aria-label={label}>{steps.map((name,index)=><button type="button" key={name} aria-label={`${index+1}. ${name}`} aria-current={index===current?'step':undefined} disabled={disabled||!onSelect||(canSelect?!canSelect(index):false)} className={index===current?'is-current':index<current?'is-past':''} onClick={()=>onSelect?.(index)}><span className="ds-step-number" aria-hidden="true">{index+1}</span><span>{name}</span></button>)}</nav>
}
