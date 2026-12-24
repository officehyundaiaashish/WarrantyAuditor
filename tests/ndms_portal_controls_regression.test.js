// Run: node tests/ndms_portal_controls_regression.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const UI = require('../modules/ndms_portal/ndms_portal_ui.js');
const Search = require('../modules/ndms_portal/ndms_portal_search.js');
const portal = fs.readFileSync(path.join(__dirname,'../modules/ndms_portal/ndms_portal.js'),'utf8');
const source = fs.readFileSync(path.join(__dirname,'../modules/ndms_portal/ndms_portal_ui.js'),'utf8');
function input(type,value,id='np-filter-test') {
    const attrs = {};
    return { tagName:'INPUT', type,value,id,dataset:{},style:{},name:'',
        setAttribute(k,v){attrs[k]=v;},getAttribute(k){return attrs[k];} };
}
for (const type of ['text','search','number','tel','email','url','password','date']) {
    const el = input(type,'test');
    UI.protectInput(el);
    assert.equal(el.type,'search',type);
    assert.equal(el.dataset.portalOriginalType,type);
    assert.equal(el.value,'test');
    assert.equal(el.id,'np-filter-test');
    for (const attr of ['autocomplete','autocorrect','autocapitalize']) assert.equal(el.getAttribute(attr),'off',attr);
    for (const attr of ['data-lpignore','data-1p-ignore','data-bwignore']) assert.equal(el.getAttribute(attr),'true',attr);
    assert.equal(el.getAttribute('data-form-type'),'other');
    assert.equal(el.getAttribute('aria-autocomplete'),'none');
    assert.match(el.name,/^wa_np_q_/);
    const name = el.name;
    UI.protectInput(el);
    assert.equal(el.name,name,'idempotent name');
    assert.equal(el.dataset.portalOriginalType,type,'idempotent original type');
    if (type === 'password') assert.equal(el.style.webkitTextSecurity,'disc');
}
const checkbox=input('checkbox','on');
UI.protectInput(checkbox);
assert.equal(checkbox.type,'checkbox');
const existing=input('text','value');existing.dataset.nfBound='1';existing.name='wa_q_33';
UI.protectInput(existing);
assert.equal(existing.name,'wa_q_33','previous app shield remains intact');
assert.equal(UI.monthInfo(2024,1).days,29);
assert.equal(UI.monthInfo(2026,1).days,28);
assert.equal(UI.monthInfo(2026,11).days,31);
assert.equal(UI.monthInfo(2027,0).first,5);
assert.equal(UI.dateString(2000,0,1),'2000-01-01');
assert.equal(Search.normalizeDate('20260230'),null);
assert.equal(Search.normalizeDate('20240229'),'2024-02-29');
assert.match(source,/select\.hidden = true/);
assert.match(source,/select\.dispatchEvent\(new Event\('change', \{ bubbles:true \}\)\)/);
assert.match(source,/input\.dispatchEvent\(new Event\('change', \{ bubbles:true \}\)\)/);
assert.doesNotMatch(source,/picker\.type\s*=\s*'date'/);
assert.match(source,/function mountInputs\(container\)[\s\S]*?querySelectorAll\('select'\)\.forEach\(mountSelect\)/);
assert.match(portal,/if \(UI\.closePopup\(null, true\)\) return true/);
assert.match(portal,/id="npFilterForm" class="np-filter-form" autocomplete="off"/);
console.log('NDMS anti-autofill, control wiring and calendar regression checks passed.');

// Minimal DOM harness exercises real click handlers, not just source markers.
class Element {
    constructor(tag) {
        this.tagName=tag.toUpperCase(); this.children=[]; this.dataset={}; this.style={};
        this.attributes={}; this.events={}; this.value=''; this.type=''; this.id='';
        this.classList={add:name=>{this.className=(this.className||'')+' '+name;}};
        this.isConnected=true; this.clientHeight=200; this.offsetTop=20;
    }
    appendChild(el) { if(el.parentElement) el.remove(); this.children.push(el); el.parentElement=this; el.isConnected=true; return el; }
    append(...els) { els.forEach(el=>this.appendChild(el)); }
    replaceChildren(...els) { this.children.slice().forEach(el=>el.remove()); this.append(...els); }
    remove() { if(this.parentElement) { this.parentElement.children=this.parentElement.children.filter(el=>el!==this); this.parentElement=null; } this.isConnected=false; }
    before(el) { const p=this.parentElement; p.children.splice(p.children.indexOf(this),0,el); el.parentElement=p; }
    after(el) { const p=this.parentElement; p.children.splice(p.children.indexOf(this)+1,0,el); el.parentElement=p; }
    contains(el) { return this===el || this.children.some(c=>c.contains(el)); }
    closest(selector) { if(selector==='[inert]') return null; return this===root||!this.parentElement?root:this.parentElement.closest(selector); }
    getBoundingClientRect(){return {left:20,top:30,bottom:70,width:250,height:200};}
    getClientRects(){return [this.getBoundingClientRect()];}
    setAttribute(key,value){this.attributes[key]=String(value);}
    getAttribute(key){return this.attributes[key];}
    removeAttribute(key){delete this.attributes[key];}
    addEventListener(type,fn){(this.events[type] ||= []).push(fn);}
    dispatchEvent(event){(this.events[event.type]||[]).forEach(fn=>fn(event));return true;}
    click(){this.dispatchEvent({type:'click',preventDefault(){},stopPropagation(){}});}
    focus(){document.activeElement=this;}
    querySelectorAll(selector) {
        const all=this.children.flatMap(el=>[el,...el.querySelectorAll('*')]);
        if(selector==='*')return all;
        return all.filter(el=>selector==='form'?el.tagName==='FORM':selector==='select'?el.tagName==='SELECT':
            selector==='input, textarea'?['INPUT','TEXTAREA'].includes(el.tagName):
            selector==='input[id], textarea[id]'?['INPUT','TEXTAREA'].includes(el.tagName)&&el.id:
            selector==='[data-portal-date]'?el.dataset.portalDate:
            selector==='[data-portal-original-type="number"]'?el.dataset.portalOriginalType==='number':false);
    }
    setCustomValidity(value){this.validationMessage=value;}
    reportValidity(){return !this.validationMessage;}
}
const root=new Element('div');
global.document={createElement:tag=>new Element(tag),activeElement:null};
global.window={};
global.innerWidth=430;global.innerHeight=850;
const form=new Element('form');root.appendChild(form);
const select=new Element('select');
select.id='np-test-select';select.options=[{textContent:'All',value:''},{textContent:'Approved',value:'A'}];
select.selectedIndex=0;Object.defineProperty(select,'selectedOptions',{get(){return [this.options[this.selectedIndex]];}});
form.appendChild(select);
let changed=0;select.addEventListener('change',()=>changed++);
const date=new Element('input');date.id='np-date';date.type='date';date.value='2024-02-01';form.appendChild(date);
let dateChanged=0;date.addEventListener('change',()=>dateChanged++);
UI.mountInputs(root);
assert.equal(form.getAttribute('autocomplete'),'off');
assert.equal(select.hidden,true);
const find=(className)=>root.querySelectorAll('*').find(el=>(el.className||'').split(' ').includes(className));
const selectTrigger=find('np-select-trigger');
selectTrigger.click();
assert.equal(selectTrigger.getAttribute('aria-expanded'),'true');
const option=root.querySelectorAll('*').find(el=>el.getAttribute('role')==='option'&&el.textContent==='Approved');
option.click();
assert.equal(select.selectedIndex,1);
assert.equal(changed,1);
assert.equal(selectTrigger.getAttribute('aria-expanded'),'false');
assert.equal(find('np-control-popup'),undefined);
assert.equal(date.type,'search');
const dateButton=find('np-date-button');dateButton.click();
const leap=root.querySelectorAll('*').find(el=>el.getAttribute('aria-label')==='2024-02-29');
assert.ok(leap);
leap.click();
assert.equal(date.value,'2024-02-29');
assert.equal(dateChanged,1);
assert.equal(dateButton.getAttribute('aria-expanded'),'false');
assert.equal(UI.normalizeDates(root),true);
dateButton.click();
assert.equal(UI.closePopup(null,true),true);
assert.equal(document.activeElement,dateButton);
assert.equal(find('np-control-popup'),undefined);
UI.mountInputs(root);
assert.equal(root.querySelectorAll('*').filter(el=>(el.className||'').includes('np-select-trigger')).length,1);
console.log('Custom dropdown selection, calendar date selection, popup dismissal and idempotent mounting passed.');
