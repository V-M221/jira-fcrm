/** Standalone slide editor packaged into the extension's content script. */
export function createSlideEditor(pptxExporter, CollaborationClient) {
  'use strict';
  const STORAGE_KEY = 'fcrm.slide-editor.v1';
  const UI_PREF_KEY = 'fcrm.slide-editor.ui.v237';
  const DB_NAME = 'fcrm-slide-deck', DB_STORE = 'decks', DB_KEY = 'current-238', DB_237_KEY = 'current-237', DB_236_KEY = 'current';
  const WIDTH = 1280, HEIGHT = 720, MARGIN = 53.44, GAP = 19.62;
  const TEXT_FONT = '"FCRM Slide Text", Arial, sans-serif';
  const DISPLAY_FONT = '"FCRM Slide Display", Arial, sans-serif';
  const WEIGHTS = [300, 400, 700];
  const layouts = {'1':[1], '2':[1,1], '2-asym':[13,17.5], '3':[1,1,1]};
  const coverPositionPrefix='fcrmSlideEditorCoverPosition',coverPositionKind='fcrm-slide-editor/cover-position/v1';
  const coverPositionSuffix=/^fcrmSlideEditorCoverPosition(?:[2-9]|[1-9][0-9]+)$/;
  const validCoverPosition=value=>Number.isInteger(value) && value>=0 && value<=100;
  function coverPositionSidecar(documentValue) {
    return Object.keys(documentValue).find(key=>{
      if(key!==coverPositionPrefix && !coverPositionSuffix.test(key))return false;
      const box=documentValue[key];return !!box && typeof box==='object' && !Array.isArray(box) && box.kind===coverPositionKind && validCoverPosition(box.value);
    });
  }
  function effectiveCoverPosition(documentValue) {
    const key=coverPositionSidecar(documentValue);
    return key?documentValue[key].value:0;
  }
  function setDocumentCoverPosition(documentValue,value) {
    if(!validCoverPosition(value))return;
    let key=coverPositionSidecar(documentValue);
    if(key){documentValue[key]={...documentValue[key],value};return;}
    key=coverPositionPrefix;let index=2;
    while(Object.hasOwn(documentValue,key))key=coverPositionPrefix+index++;
    documentValue[key]={kind:coverPositionKind,value};
  }
  const columnRatios=['half','third','quarter'],ratioSidecarPrefix='fcrmSlideEditorColumnRatio',ratioSidecarKind='fcrm-slide-editor/column-ratio/v1';
  const ratioSidecarSuffix=/^fcrmSlideEditorColumnRatio(?:[2-9]|[1-9][0-9]+)$/;
  const isColumnRatio=value=>typeof value==='string' && columnRatios.includes(value);
  function columnRatioSidecar(doc) {
    return Object.keys(doc).find(key=>{
      if(key!==ratioSidecarPrefix && !ratioSidecarSuffix.test(key))return false;
      const box=doc[key];return !!box && typeof box==='object' && !Array.isArray(box) && box.kind===ratioSidecarKind && isColumnRatio(box.value);
    });
  }
  function effectiveColumnRatio(doc) {
    const sidecar=columnRatioSidecar(doc);
    return sidecar?doc[sidecar].value:'half';
  }
  function hasForeignColumnRatio(doc) {
    return Object.hasOwn(doc,'columnRatio') && !columnRatioSidecar(doc);
  }
  function setColumnRatio(doc,value) {
    if(!isColumnRatio(value))return;
    const sidecar=columnRatioSidecar(doc);
    if(sidecar){doc[sidecar]={...doc[sidecar],value};return;}
    // Older versions accepted arbitrary JSON under unknown names. Do not
    // overwrite such a value, or an unrelated field that happens to use our
    // preferred sidecar name; choose a free suffix and mark our own object.
    let key=ratioSidecarPrefix,index=2;
    while(Object.hasOwn(doc,key))key=ratioSidecarPrefix+index++;
    doc[key]={kind:ratioSidecarKind,value};
  }
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const uid = () => 's' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  const weight = (value, fallback = 400) => WEIGHTS.includes(Number(value)) ? Number(value) : fallback;
  const LINK_VIEW_KEY='fcrmSlideEditorLinkView',LINK_VIEW_KIND='fcrm-slide-editor/link-view/v1';
  const actualLinkType = link => link.type;
  const linkPosition = link => link.placement || 'content';
  const TASK_STATUS_KEY='fcrmSlideEditorTaskStatus',TASK_STATUS_KIND='fcrm-slide-editor/task-status/v1';
  function markedSetting(owner,prefix,kind,valid) {
    if(!owner || typeof owner!=='object')return null;
    for(const key of Object.keys(owner)){
      if(!key.startsWith(prefix))continue;
      const suffix=key.slice(prefix.length);
      if(suffix && (!/^[1-9]\d*$/.test(suffix) || !Number.isSafeInteger(Number(suffix)) || Number(suffix)<2))continue;
      const value=owner[key];
      if(value && typeof value==='object' && !Array.isArray(value) && value.kind===kind && valid(value))return {key,value};
    }
    return null;
  }
  const validLinkView = value => value.value==='standard' || (value.value==='text' && ['prominent','compact'].includes(value.variantAnchor));
  const validTaskStatus = value => ['dot','badge'].includes(value.value);
  const LINK_COMPOSITION_KEY='fcrmSlideEditorLinkComposition',LINK_COMPOSITION_KIND='fcrm-slide-editor/link-composition/v1';
  const validLinkComposition = value => ['merged','separate'].includes(value.value);
  const linkCompositionSetting = link => markedSetting(link,LINK_COMPOSITION_KEY,LINK_COMPOSITION_KIND,validLinkComposition)?.value.value || 'auto';
  const CALENDAR_VIEW_KEY='fcrmSlideEditorCalendarView',CALENDAR_VIEW_KIND='fcrm-slide-editor/calendar-view/v1';
  const validCalendarView = value => ['compact','bands'].includes(value.view) && [1,2,3].includes(value.legendColumns);
  const calendarViewSetting = plan => markedSetting(plan,CALENDAR_VIEW_KEY,CALENDAR_VIEW_KIND,validCalendarView)?.value || {view:'compact',legendColumns:1};
  const linkViewSetting = link => markedSetting(link,LINK_VIEW_KEY,LINK_VIEW_KIND,validLinkView);
  const taskStatusSetting = task => markedSetting(task,TASK_STATUS_KEY,TASK_STATUS_KIND,validTaskStatus);
  function writeMarkedSetting(owner,prefix,kind,valid,patch) {
    const existing=markedSetting(owner,prefix,kind,valid);let key=existing?.key || prefix,index=2;
    if(!existing)while(Object.hasOwn(owner,key))key=prefix+index++;
    owner[key]={...(existing?.value || {}),kind,...patch};return owner[key];
  }
  // The anchor makes an explicit variant change in 3.5.239 take precedence.
  const textOnlyLink = link => {const view=linkViewSetting(link)?.value;return !!view && view.value==='text' && view.variantAnchor===(link.variant || 'prominent');};
  const taskStatusShape = task => taskStatusSetting(task)?.value.value || 'dot';
  const font = (value, size, family = DISPLAY_FONT, fallback = 400) => weight(value, fallback) + ' ' + size + 'px ' + family;
  const validColor = (color, fallback) => /^#[0-9a-f]{6}$/i.test(color || '') ? color : fallback;
  function colorContrast(first,second) {
    function luminance(color){const channel=part=>{const n=parseInt(part,16)/255;return n<=0.04045?n/12.92:Math.pow((n+0.055)/1.055,2.4);};return .2126*channel(color.slice(1,3))+.7152*channel(color.slice(3,5))+.0722*channel(color.slice(5,7));}
    const a=luminance(first),b=luminance(second);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
  }
  function mutedInk(foreground,background) {
    // Keep neighboring-month dates visibly distinct without sacrificing the
    // required text contrast against the actual themed background.
    for(let percent=60;percent<=100;percent+=2){
      const ink='#'+[1,3,5].map(i=>{const a=parseInt(foreground.slice(i,i+2),16),b=parseInt(background.slice(i,i+2),16);return Math.round(b+(a-b)*percent/100).toString(16).padStart(2,'0');}).join('');
      if(colorContrast(ink,background)>=4.5)return ink;
    }
    return foreground;
  }
  function sectionParts(value) {
    const section=String(value.section || '');
    if(typeof value.subsystem==='string')return {section,subsystem:value.subsystem};
    const index=section.indexOf('\n');
    return index<0?{section,subsystem:''}:{section:section.slice(0,index),subsystem:section.slice(index+1)};
  }
  const newDoc = (template='content') => ({
    schema:1, template, title:template==='cover'?'Заголовок презентации':'ЗАГОЛОВОК СЛАЙДА',
    section:'Технологии CX\nCRM', coverSubtitle:'', coverSpeakers:'', coverDate:'', layout:'3', columns:[[],[],[]]
  });
  const badge = () => ({enabled:false, text:'В работе', color:'#2559F6', due:'', compound:false, position:'top'});
  function localToday(){const now=new Date();return String(now.getFullYear()).padStart(4,'0')+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');}
  function groupRatios(count){return count===2?[['equal','50% / 50%',[1,1]],['1:2','1/3 + 2/3',[1,2]],['2:1','2/3 + 1/3',[2,1]],['1:3','1/4 + 3/4',[1,3]],['3:1','3/4 + 1/4',[3,1]]]:count===3?[['equal','Равные',[1,1,1]],['1:2:1','1/4 + 1/2 + 1/4',[1,2,1]],['2:1:1','1/2 + 1/4 + 1/4',[2,1,1]],['1:1:2','1/4 + 1/4 + 1/2',[1,1,2]]]:[['equal','Одна колонка',[1]]];}
  function newCalendar(){const today=localToday(),year=Number(today.slice(0,4)),month=Number(today.slice(5,7));return {id:uid(),title:'',titleWeight:700,axisWeight:400,legendWeight:400,mode:'month',year,month,quarter:Math.ceil(month/3),weekStart:today,events:[]};}
  function newGantt(){const today=localToday(),year=Number(today.slice(0,4)),month=Number(today.slice(5,7)),last=new Date(year,month,0).getDate();return {id:uid(),title:'График',titleWeight:700,axisWeight:400,start:today.slice(0,8)+'01',end:today.slice(0,8)+String(last).padStart(2,'0'),activities:[]};}
  const newChart=()=>({type:'line',data:'Период\tПоказатель\nЯнв\t25\nФев\t40\nМар\t55',colors:[],widths:[],seriesMarkers:[],height:260,smooth:false,markers:true,showX:true,showY:true,xAxis:'bottom',yAxis:'left',xTitle:'',yTitle:'',grid:true,legend:'bottom',labels:'none',min:'',max:'',note:'',notePosition:'bottom'});
  const newMetrics=()=>({data:'Показатель\t96,5%\nВремя\t4,2 мин\nРезультат\t578,4',columns:3,dividers:true,colors:[]});
  const newKpi=()=>({value:'83,9',unit:'%',delta:'',trend:'up',sentiment:'positive',previous:'',period:'',note:'',notePosition:'auto'});
  const createItem = type => ({
    id:uid(), type, title:({group:'Группа', accent:'Акцентная шапка', text:'Текстовый блок', image:'Изображение', island:'Новый остров',card:'Новый остров',calendar:'Календарь'})[type] || 'Новая карточка',
    body:'', color:'#AEFF65', colorMode:type==='accent'?'inherit':undefined, backgroundColor:['card','island'].includes(type)?'#0C0E10':undefined, backgroundColorMode:['card','island'].includes(type)?'explicit':undefined, badges:[], tables:[],links:[],tasks:[], calendar:type==='calendar'?newCalendar():undefined,children:type === 'group' ? [] : undefined, innerColumns:1, image:'', imageName:''
  });
  const createTableRow = kind => kind === 'section'
    ? {id:uid(), kind:'section', text:'Новый раздел', weight:700}
    : {id:uid(), kind:'item', number:'', text:'Новый пункт', highlight:'', numberWeight:400, textWeight:400, highlightWeight:700,highlightColorMode:'inherit'};
  const issueTypeRequests = new Map();
  const images = new Map(), mounted = new WeakSet(), imageRequests = new WeakMap(), jiraStatuses = new Map();
  let jiraSyncPromise=null,jiraSyncSerial=0,jiraSyncLastProblem=0;
  let doc = newDoc(), firstSlide = {id:uid(),document:doc}, deck = {schema:3,activeId:firstSlide.id,slides:[firstSlide]};
  let selected = null, container = null, saved = false, corrupt = false, corruptRecoveryApproved = false, storageError = '', message = '', messageKind = 'info', preview = false, hits = [], linkRects = [], problems = [];
  let slideManagerOpen = false, addModalOpen = false, layoutModalOpen = false, layersHidden = false, inspectorTab = 'basic';
  let tableModal=null;
  let shared=null,sharedClient=null,sharedList=[],sharedPanel=false,sharedLocal=null,sharedBusy=false,sharedError='';
  let initialNote = 'Новый слайд', pendingConfirm = null, activeTableRow = null, activeBadgeId = null, activeEntityId = null, fontsReady = Promise.resolve(), fontWarning = '', viewportBound = false, fitFrame = 0, canvasZoom = 1, addType = 'group', addColumn = 0, layoutObserver = null;
  let selectedEntityId=null,selectedEntityKind=null;
  let inspectorWidth=320,inspectorDrag=null,pointerFocusPending=false;
  // Invalid numeric drafts belong to the presentation and slide, not its data.
  // They survive switching slides until corrected, but are never persisted.
  const coverPositionDrafts=new Map();
  const coverPositionDraftKey=slideId=>JSON.stringify([activePresentationId,slideId]);
  let backupReadToken=0;
  try {const pref=JSON.parse(localStorage.getItem(UI_PREF_KEY) || '{}');if(Number.isFinite(pref.inspectorWidth))inspectorWidth=Math.max(280,Math.min(640,pref.inspectorWidth));if(Number.isFinite(pref.canvasZoom))canvasZoom=Math.max(1,Math.min(3,pref.canvasZoom));}catch(error){}
  const sectionState = new Map();let lastInspectorKey='',confirmReturnFocus='';
  let db = null, ready = false, openPending = null, initializationPending = null, expectedRevision = null, expectedGeneration, expectedRecordRaw, corruptBackup = null, corruptSource = '', unsupportedRecord = false, recoverableRecordBackup = null, localRevision = 0, savedRevision = 0, writing = false, conflict = false, saveFailed = false;
  let recoveryBaseline = null;
  let detachedCorruptBackup = false, corruptBackupDownloaded = false;
  let committedLegacyDigest = null, desiredLegacyDigest = null, legacyNotice = null, legacyCheckError = '', legacyCheckBlocked = false, legacyChecking = false, legacyRecheckPending = null;
  let legacyFreshPending=null,legacyFreshAgain=false;
  let presentations=[],activePresentationId='main',source236Committed=null,source236Desired=null,source236AckRaw=undefined,source236PendingCopy=null,source236Recovery=[],source236Notice=null,source236Error='',source236RecoverableBackup=null,source236Checking=null,source236Recheck=false,source236Blocked=false,source236DecisionPending=false,source236Retrying=false;
  let source237Committed=null,source237Desired=null,source237AckRaw=undefined,source237PendingCopy=null,source237Recovery=[],source237Notice=null,source237Error='',source237RecoverableBackup=null,source237Checking=null,source237Recheck=false,source237Blocked=false,source237DecisionPending=false;

  function validDocument(value) {
    if (!value || typeof value !== 'object' || value.schema !== 1 || typeof value.title !== 'string' || typeof value.section !== 'string' ||
        (value.template !== undefined && !['content','cover'].includes(value.template)) ||
        ['coverSubtitle','coverSpeakers','coverDate','subsystem','coverAvatarName','coverSpeakerDescription'].some(key=>value[key]!==undefined && typeof value[key]!=='string') ||
        (value.coverAvatar!==undefined && (typeof value.coverAvatar!=='string' || (value.coverAvatar && !/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(value.coverAvatar)))) ||
        !Object.hasOwn(layouts,value.layout) || !Array.isArray(value.columns) || value.columns.length !== layouts[value.layout].length) return false;
    if(value.coverExtraSpeakers!==undefined && (!Array.isArray(value.coverExtraSpeakers) || value.coverExtraSpeakers.length>5 || !value.coverExtraSpeakers.every(person=>person && typeof person.id==='string' && typeof person.name==='string' && typeof person.description==='string' && typeof person.avatarName==='string' && typeof person.avatar==='string' && (!person.avatar || /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(person.avatar)))))return false;
    // Unknown ratio values in older JSON copies must remain readable and be
    // preserved until the user explicitly chooses a supported ratio.
    if(value.columnAlignments!==undefined && (!Array.isArray(value.columnAlignments) || value.columnAlignments.length!==value.columns.length || !value.columnAlignments.every(v=>['flow','bottom'].includes(v))))return false;
    const ids = new Set(), rowIds = new Set(), badgeIds = new Set(), tableIds = new Set(), entityIds = new Set(), allowed = new Set(['text','card','accent','group','island','image','calendar']);
    const validWeight = v => v === undefined || WEIGHTS.includes(Number(v));
    if (!validWeight(value.titleWeight) || !validWeight(value.sectionWeight) || !validWeight(value.subsystemWeight) ||
        !validWeight(value.coverSubtitleWeight) || !validWeight(value.coverSpeakersWeight) || !validWeight(value.coverDateWeight)) return false;
    function validTable(table) {
      if (!table || typeof table !== 'object' || !['single','double'].includes(table.layout) || !Array.isArray(table.rows)) return false;
      if(table.gridColumns!==undefined && (!Array.isArray(table.gridColumns) || table.gridColumns.length<2 || table.gridColumns.length>6 || !table.gridColumns.every(col=>col && typeof col.title==='string' && ['text','badge','link'].includes(col.type) && (col.width===undefined || (Number.isInteger(col.width) && col.width>=1 && col.width<=100)) && (col.source===undefined || (Number.isInteger(col.source) && col.source>=0 && col.source<6)) && /^#[0-9a-f]{6}$/i.test(col.color))))return false;
      if(table.gridColumns && new Set(table.gridColumns.map((col,i)=>tableColumnSource(col,i))).size!==table.gridColumns.length)return false;
      return table.rows.every(row => {
        if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id || rowIds.has(row.id)) return false;
        rowIds.add(row.id);
        if (row.kind === 'section') return typeof row.text === 'string' && validWeight(row.weight);
        return row.kind === 'item' && (row.cellSettings===undefined || (Array.isArray(row.cellSettings) && row.cellSettings.length<=6 && row.cellSettings.every(v=>v===null || (v && typeof v==='object' && (v.color===undefined || /^#[0-9a-f]{6}$/i.test(v.color)) && (v.url===undefined || typeof v.url==='string') && (v.accent===undefined || typeof v.accent==='string') && (v.note===undefined || typeof v.note==='string') && (v.jiraSync===undefined || typeof v.jiraSync==='boolean') && (v.statusStyle===undefined || ['text','jira','neutral'].includes(v.statusStyle)) && (v.inlineHighlights===undefined || (Array.isArray(v.inlineHighlights) && v.inlineHighlights.length<=30 && v.inlineHighlights.every(r=>r && Number.isInteger(r.start) && Number.isInteger(r.end) && r.start>=0 && r.end>r.start))) && (v.linksLayout===undefined || ['vertical','horizontal'].includes(v.linksLayout)) && (v.linksGroup===undefined || ['separate','grouped'].includes(v.linksGroup)) && (v.links===undefined || (Array.isArray(v.links) && v.links.length<=20 && v.links.every(link=>{if(!link || typeof link.id!=='string' || !link.id || entityIds.has(link.id) || !['jira','planner','figma'].includes(link.type) || typeof link.label!=='string' || typeof link.url!=='string')return false;entityIds.add(link.id);return true;}))))))) && (row.extraCells===undefined || (Array.isArray(row.extraCells) && row.extraCells.length<=4 && row.extraCells.every(value=>typeof value==='string'))) && typeof row.number === 'string' && typeof row.text === 'string' &&
          (row.highlight === undefined || typeof row.highlight === 'string') && (row.highlightColor === undefined || /^#[0-9a-f]{6}$/i.test(row.highlightColor)) && (row.highlightColorMode===undefined || ['inherit','auto','explicit'].includes(row.highlightColorMode)) &&
          validWeight(row.numberWeight) && validWeight(row.textWeight) && validWeight(row.highlightWeight);
      });
    }
    function validItem(item, inside = false, depth = 0) {
      if (depth > 32 || !item || typeof item !== 'object' || !allowed.has(item.type) ||
          (inside && !['text','image','island','accent','group','calendar'].includes(item.type)) || (!inside && item.type === 'island') ||
          typeof item.id !== 'string' || !item.id || ids.has(item.id) || typeof item.title !== 'string' ||
          typeof item.body !== 'string' || typeof item.color !== 'string' || !validWeight(item.titleWeight) ||
          !validWeight(item.bodyWeight) || (item.titleColor !== undefined && typeof item.titleColor !== 'string')) return false;
      ids.add(item.id);
      if (item.image !== undefined && (typeof item.image !== 'string' || (item.image && !/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(item.image)))) return false;
      if (item.imageName !== undefined && typeof item.imageName !== 'string') return false;
      if (item.imageMode !== undefined && !['inline','contain','cover'].includes(item.imageMode)) return false;
      if (item.titlePosition !== undefined && !['inside','top','bottom'].includes(item.titlePosition)) return false;
      if(item.themeMode!==undefined && !['inherit','auto','custom'].includes(item.themeMode))return false;
      if(item.themePalette!==undefined && typeof item.themePalette!=='string' && (!item.themePalette || typeof item.themePalette!=='object' || Array.isArray(item.themePalette)))return false;
      if(item.colorMode!==undefined && !['inherit','auto','explicit'].includes(item.colorMode))return false;
      if(item.linksGroup!==undefined && !['separate','grouped'].includes(item.linksGroup))return false;
      if(item.tasksGroup!==undefined && !['separate','grouped'].includes(item.tasksGroup))return false;
      if(item.linksLayout!==undefined && !['vertical','horizontal'].includes(item.linksLayout))return false;
      if (item.imageShade !== undefined && (!Number.isFinite(Number(item.imageShade)) || Number(item.imageShade)<0 || Number(item.imageShade)>80)) return false;
      if (item.badge !== undefined) {
        const b = item.badge;
        if (!b || typeof b !== 'object' || typeof b.enabled !== 'boolean' || typeof b.text !== 'string' ||
            typeof b.color !== 'string' || typeof b.due !== 'string' || typeof b.compound !== 'boolean' ||
            (b.position !== undefined && !['top','bottom'].includes(b.position)) || !validWeight(b.textWeight) || !validWeight(b.dueWeight)) return false;
      }
      if(item.badges!==undefined && (!Array.isArray(item.badges) || !item.badges.every(b=>{
        if(!b || typeof b.id!=='string' || !b.id || badgeIds.has(b.id) || typeof b.enabled!=='boolean' || typeof b.text!=='string' || typeof b.color!=='string' || typeof b.due!=='string' || typeof b.compound!=='boolean' || (b.colorMode!==undefined && !['inherit','auto','explicit'].includes(b.colorMode)) || (b.position!==undefined && !['top','bottom'].includes(b.position)) || !validWeight(b.textWeight) || !validWeight(b.dueWeight))return false;
        badgeIds.add(b.id);return true;
      })))return false;
      if (item.table !== undefined && !validTable(item.table)) return false;
      if(item.tables!==undefined && (!Array.isArray(item.tables) || !item.tables.every(table=>{if(!table || typeof table.id!=='string' || !table.id || tableIds.has(table.id))return false;tableIds.add(table.id);return validTable(table);})))return false;
      const unique=value=>{if(!value || typeof value.id!=='string' || !value.id || entityIds.has(value.id))return false;entityIds.add(value.id);return true;};
      if(item.links!==undefined && (!Array.isArray(item.links) || !item.links.every(link=>unique(link) && ['jira','planner','figma'].includes(link.type) && (link.placement===undefined || ['content','top','bottom'].includes(link.placement)) && typeof link.label==='string' && typeof link.url==='string' && (link.status===undefined || typeof link.status==='string') && (link.variant===undefined || ['prominent','compact'].includes(link.variant)) && (link.appearance===undefined || ['color','neutral'].includes(link.appearance)) && (link.jiraTitle===undefined || ['outside','inside'].includes(link.jiraTitle)) && (link.jiraIconOnly===undefined || typeof link.jiraIconOnly==='boolean') && (link.statusPlacement===undefined || ['inline','right'].includes(link.statusPlacement)) && (link.statusVisible===undefined || typeof link.statusVisible==='boolean') && (link.jiraSync===undefined || typeof link.jiraSync==='boolean') && (link.statusColorMode===undefined || ['inherit','explicit','neutral'].includes(link.statusColorMode)) && (link.statusColor===undefined || /^#[0-9a-f]{6}$/i.test(link.statusColor)) && validWeight(link.labelWeight) && validWeight(link.statusWeight))))return false;
      const validEntityColor=value=>(value.color===undefined || typeof value.color==='string') && (value.colorMode===undefined || ['inherit','auto','explicit'].includes(value.colorMode));
      if(item.tasks!==undefined && (!Array.isArray(item.tasks) || !item.tasks.every(task=>unique(task) && typeof task.label==='string' && typeof task.status==='string' && (task.description===undefined || (typeof task.description==='string' && task.description.length<=4000)) && (task.url===undefined || typeof task.url==='string') && (task.linkId===undefined || typeof task.linkId==='string') && (task.showNumber===undefined || typeof task.showNumber==='boolean') && (task.statusVisible===undefined || typeof task.statusVisible==='boolean') && (task.jiraSync===undefined || typeof task.jiraSync==='boolean') && (task.contentLayout===undefined || ['vertical','horizontal'].includes(task.contentLayout)) && validEntityColor(task) && validWeight(task.labelWeight) && validWeight(task.statusWeight))))return false;
      if(item.chart!==undefined){const v=item.chart;if(!v || (v.note!==undefined && (typeof v.note!=='string' || v.note.length>1000)) || (v.notePosition!==undefined && !['top','bottom'].includes(v.notePosition)) || !['line','bar'].includes(v.type) || typeof v.data!=='string' || v.data.length>100000 || !Array.isArray(v.colors) || v.colors.length>8 || !v.colors.every(c=>/^#[0-9a-f]{6}$/i.test(c)) || (v.widths!==undefined && (!Array.isArray(v.widths) || v.widths.length>8 || !v.widths.every(n=>[1,2,3,4].includes(Number(n))))) || (v.seriesMarkers!==undefined && (!Array.isArray(v.seriesMarkers) || v.seriesMarkers.length>8 || !v.seriesMarkers.every(x=>typeof x==='boolean'))) || ![190,260,320,380].includes(Number(v.height)) || !['top','bottom'].includes(v.xAxis) || !['left','right'].includes(v.yAxis) || !['top','bottom','left','right','none'].includes(v.legend) || !['none','all','last'].includes(v.labels) || !['xTitle','yTitle','min','max'].every(key=>typeof v[key]==='string') || !['smooth','markers','showX','showY','grid'].every(key=>typeof v[key]==='boolean'))return false;}
      if(item.metrics!==undefined){const v=item.metrics;if(!v || typeof v.data!=='string' || v.data.length>100000 || ![1,2,3,4,5,6].includes(Number(v.columns)) || typeof v.dividers!=='boolean' || (v.colors!==undefined && (!Array.isArray(v.colors) || v.colors.length>24 || !v.colors.every(c=>c==='' || /^#[0-9a-f]{6}$/i.test(c)))))return false;}
      if(item.kpi!==undefined){const v=item.kpi;if(!v || !['value','unit','delta','previous','period','note'].every(key=>typeof v[key]==='string' && v[key].length<=1000) || !['up','down','neutral'].includes(v.trend) || !['positive','negative','neutral'].includes(v.sentiment) || (v.notePosition!==undefined && !['auto','side','below','bottom'].includes(v.notePosition)))return false;}
      if(item.gantt!==undefined){const plan=item.gantt;if(!unique(plan) || typeof plan.start!=='string' || typeof plan.end!=='string' || (plan.title!==undefined && typeof plan.title!=='string') || !validWeight(plan.titleWeight) || !validWeight(plan.axisWeight) || !Array.isArray(plan.activities) || !plan.activities.every(a=>unique(a) && typeof a.label==='string' && typeof a.start==='string' && typeof a.end==='string' && validEntityColor(a) && validWeight(a.labelWeight)))return false;}
      if(item.calendar!==undefined){const calendar=item.calendar;if(!unique(calendar) || !['week','month','quarter','three-months'].includes(calendar.mode) || (calendar.title!==undefined && typeof calendar.title!=='string') || !Array.isArray(calendar.events) || !validWeight(calendar.titleWeight) || !validWeight(calendar.axisWeight) || !validWeight(calendar.legendWeight) || !calendar.events.every(e=>unique(e) && typeof e.label==='string' && typeof e.start==='string' && typeof e.end==='string' && validEntityColor(e) && validWeight(e.labelWeight) && validWeight(e.dateWeight)))return false;}
      if (item.type === 'group') return Array.isArray(item.children) && (item.innerColumns === undefined || [1,2,3].includes(Number(item.innerColumns))) && (item.innerRatio===undefined || ['equal','1:2','2:1','1:3','3:1','1:2:1','2:1:1','1:1:2'].includes(item.innerRatio)) && item.children.every(child => validItem(child,true,depth+1));
      return item.children === undefined || (Array.isArray(item.children) && item.children.length === 0);
    }
    return value.columns.every(column => Array.isArray(column) && column.every(item => validItem(item)));
  }
  function validDeck(value) {
    if (!value || ![1,2,3].includes(value.schema) || !Array.isArray(value.slides) || !value.slides.length || typeof value.activeId!=='string') return false;
    const ids=new Set();
    return value.slides.every(slide=>{
      if(!slide || typeof slide.id!=='string' || !slide.id || ids.has(slide.id) || !validDocument(slide.document))return false;
      ids.add(slide.id);return true;
    }) && ids.has(value.activeId);
  }
  function validPresentations(record) {
    if(record.presentations===undefined)return true;
    if(!Array.isArray(record.presentations) || !record.presentations.length || typeof record.activePresentationId!=='string')return false;
    const ids=new Set();
    if(!record.presentations.every(item=>item && typeof item.id==='string' && item.id && !ids.has(item.id) && (ids.add(item.id),true) && typeof item.name==='string' && validDeck(item.deck)))return false;
    const active=record.presentations.find(item=>item.id===record.activePresentationId);
    return !!active && JSON.stringify(active.deck)===JSON.stringify(record.deck);
  }
  function isLosslessJson(value,seen=new WeakSet()) {
    if(value===null || typeof value==='string' || typeof value==='boolean')return true;
    if(typeof value==='number')return Number.isFinite(value) && !Object.is(value,-0);
    if(typeof value!=='object' || seen.has(value))return false;
    seen.add(value);
    if(Array.isArray(value)){
      const keys=Object.keys(value);
      return keys.length===value.length && keys.every((key,index)=>key===String(index) && isLosslessJson(value[index],seen)) && Object.getOwnPropertySymbols(value).length===0;
    }
    const proto=Object.getPrototypeOf(value);if(proto!==Object.prototype && proto!==null)return false;
    const keys=Object.keys(value);
    return keys.length===Object.getOwnPropertyNames(value).length && Object.getOwnPropertySymbols(value).length===0 && keys.every(key=>isLosslessJson(value[key],seen));
  }
  function adoptRecord(record) {
    // Prepare everything first: a malformed structured-clone value may throw
    // while serializing or upgrading. Do not expose a revision that would make
    // an unrelated in-memory document eligible to overwrite that record.
    if(!isLosslessJson(record))throw new Error('Формат презентации не распознан');
    const raw=JSON.stringify(record);if(typeof raw!=='string')throw new Error('Формат презентации не распознан');
    const nextDeck=upgradeDeck(record.deck),nextDoc=nextDeck.slides.find(slide=>slide.id===nextDeck.activeId).document;
    const nextPresentations=Array.isArray(record.presentations)?record.presentations.map(item=>({...item,deck:upgradeDeck(item.deck)})):[{id:'main',name:'Основная презентация',deck:nextDeck}];
    const nextActive=record.activePresentationId || 'main',active=nextPresentations.find(item=>item.id===nextActive);if(active)active.deck=nextDeck;
    expectedRevision=record.revision;expectedGeneration=record.generation;expectedRecordRaw=raw;
    deck=nextDeck;doc=nextDoc;source236Committed=record.source236 ?? null;source236Desired=source236Committed;source237Committed=record.source237 ?? null;source237Desired=source237Committed;presentations=nextPresentations;activePresentationId=nextActive;
  }
  function openDatabase() {
    if (db) return Promise.resolve(db);
    if (openPending) return openPending;
    openPending = new Promise((resolve,reject) => {
      let request;
      try { request = indexedDB.open(DB_NAME,1); } catch(error) { reject(error); return; }
      request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(DB_STORE)) request.result.createObjectStore(DB_STORE); };
      request.onerror = () => reject(request.error || new Error('IndexedDB unavailable'));
      request.onblocked = () => reject(new Error('IndexedDB blocked'));
      request.onsuccess = () => {
        db=request.result;
        db.onversionchange=()=>{db.close();db=null;};
        resolve(db);
      };
    }).finally(()=>{openPending=null;});
    return openPending;
  }
  function readDatabase(database,key=DB_KEY) {
    return new Promise((resolve,reject)=>{
      let tx,record;
      try {
        tx=database.transaction(DB_STORE,'readonly');
        const request=tx.objectStore(DB_STORE).get(key);
        request.onsuccess=()=>{record=request.result;};
      } catch(error) {reject(error);return;}
      tx.oncomplete=()=>resolve(record);
      tx.onerror=()=>reject(tx.error || new Error('IndexedDB read failed'));
      tx.onabort=()=>reject(tx.error || new Error('IndexedDB read aborted'));
    });
  }
  function upgradeDocument(value) {
    const copy=JSON.parse(JSON.stringify(value));
    function visit(list){for(const item of list){
      if(!Array.isArray(item.badges))item.badges=item.badge?[{...item.badge,id:uid()}]:[];delete item.badge;
      if(!Array.isArray(item.tables))item.tables=item.table?[{...item.table,id:uid()}]:[];delete item.table;
      if(item.calendar?.events)for(const event of item.calendar.events)if(event.dateWeight===undefined)event.dateWeight=weight(item.calendar.axisWeight,400);
      if(item.type==='group')visit(item.children || []);
    }}
    copy.columns.forEach(visit);return copy;
  }
  function upgradeDeck(value) {
    const copy=JSON.parse(JSON.stringify(value));copy.schema=3;copy.slides.forEach(slide=>{slide.document=upgradeDocument(slide.document);});return copy;
  }
  function duplicateValue(value) {
    const copy=JSON.parse(JSON.stringify(value)),ids=new Map();
    function assign(node){if(!node || typeof node!=='object')return;if(Array.isArray(node)){node.forEach(assign);return;}if(typeof node.id==='string' && node.id){const old=node.id,next=uid();ids.set(old,next);node.id=next;}Object.values(node).forEach(assign);}
    function reconnect(node){if(!node || typeof node!=='object')return;if(Array.isArray(node)){node.forEach(reconnect);return;}for(const [key,value] of Object.entries(node)){if(key!=='id' && /Id$/i.test(key) && typeof value==='string' && ids.has(value))node[key]=ids.get(value);else if(/Ids$/i.test(key) && Array.isArray(value))node[key]=value.map(entry=>ids.get(entry) || entry);else reconnect(value);}}
    assign(copy);reconnect(copy);return copy;
  }
  async function snapshot236(record) {
    if(record===undefined)return {raw:undefined,fingerprint:null,revision:null,record:undefined};
    if(!isLosslessJson(record)){
      let recoverable=null;try{if(validDeck(record?.deck) && isLosslessJson(record.deck))recoverable=JSON.stringify({format:'fcrm-slide-deck-backup-v3',deck:upgradeDeck(record.deck)},null,2);}catch(error){}
      throw Object.assign(new Error('Запись 3.5.236 нельзя полностью представить в JSON'),{sourceUnsupported:true,recoverable});
    }
    const raw=JSON.stringify(record);if(typeof raw!=='string' || !globalThis.crypto?.subtle)throw new Error('Не удалось проверить презентацию 3.5.236');
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
    return {raw,fingerprint:[...new Uint8Array(bytes)].map(value=>value.toString(16).padStart(2,'0')).join(''),revision:record?.revision ?? null,record};
  }
  function validSource237(record) {
    return !!record && Number.isSafeInteger(record.revision) && record.revision>0 &&
      validDeck(record.deck) && [1,2].includes(record.deck.schema) && validPresentations(record) &&
      (record.presentations===undefined || record.presentations.every(item=>[1,2].includes(item.deck.schema)));
  }
  async function snapshot237(record) {
    if(record===undefined)return {raw:undefined,fingerprint:null,revision:null,record:undefined};
    if(!isLosslessJson(record)) {
      let recoverable=null;
      try {
        if(validSource237(record) && isLosslessJson(record.deck) && (record.presentations===undefined || record.presentations.every(item=>isLosslessJson(item)))) {
          const backup={format:'fcrm-slide-deck-backup-v3',deck:upgradeDeck(record.deck)};
          if(record.presentations!==undefined){backup.presentations=record.presentations.map(item=>({...item,deck:upgradeDeck(item.deck)}));backup.activePresentationId=record.activePresentationId;const active=backup.presentations.find(item=>item.id===backup.activePresentationId);if(active)active.deck=backup.deck;}
          recoverable=JSON.stringify(backup,null,2);
        }
      } catch(error) {}
      throw Object.assign(new Error('Запись 3.5.237 нельзя полностью представить в JSON'),{source237Unsupported:true,recoverable});
    }
    const raw=JSON.stringify(record);if(typeof raw!=='string' || !globalThis.crypto?.subtle)throw new Error('Не удалось проверить презентации 3.5.237');
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
    return {raw,fingerprint:[...new Uint8Array(bytes)].map(value=>value.toString(16).padStart(2,'0')).join(''),revision:record?.revision ?? null,record};
  }
  async function bootstrap237(database) {
    // The current versions share the target key. 237 and 236 retain their records.
    for(let attempt=0;attempt<5;attempt++) {
      const current=await readDatabase(database);if(current!==undefined)return {record:current,created:false};
      const source237=await snapshot237(await readDatabase(database,DB_237_KEY));
      if(source237.record!==undefined && !validSource237(source237.record))throw Object.assign(new Error('Сохранённые презентации 3.5.237 повреждены'),{source237Snapshot:source237});
      const source236=source237.record===undefined?await snapshot236(await readDatabase(database,DB_236_KEY)):null;
      if(source236?.record!==undefined && source236 && (!Number.isSafeInteger(source236.record?.revision) || source236.record.revision<1 || !validDeck(source236.record.deck)))throw Object.assign(new Error('Сохранённая презентация 3.5.236 повреждена'),{sourceSnapshot:source236});
      let migrated=null;
      if(source237.record!==undefined) {
        const source=source237.record,converted=upgradeDeck(source.deck);
        const list=Array.isArray(source.presentations)?source.presentations.map(item=>({...item,deck:upgradeDeck(item.deck)})):[{id:'main',name:'Основная презентация',deck:converted}];
        const active=source.activePresentationId || 'main',activeEntry=list.find(item=>item.id===active);if(!activeEntry)throw new Error('Активная презентация 3.5.237 не найдена');
        activeEntry.deck=converted;
        migrated={revision:1,generation:globalThis.crypto?.randomUUID?.() || uid(),deck:converted,legacyDigest:source.legacyDigest ?? null,source236:source.source236 ?? null,source237:sourceMarker(source237),presentations:list,activePresentationId:active};
      } else if(source236?.record!==undefined) {
        migrated={revision:1,generation:globalThis.crypto?.randomUUID?.() || uid(),deck:upgradeDeck(source236.record.deck),legacyDigest:source236.record.legacyDigest ?? null,source236:sourceMarker(source236),source237:null};
      }
      // The record holds the active deck twice. Structured clone preserves object
      // aliases, while isLosslessJson deliberately rejects repeated references.
      // Materialize the JSON representation before storing it.
      if(migrated)migrated=JSON.parse(JSON.stringify(migrated));
      try {
        return await new Promise((resolve,reject)=>{
          let tx,result,old237,newValue,old236,got237=false,gotNew=false,got236=!!source237.record,changed=false;
          try {
            tx=database.transaction(DB_STORE,'readwrite');const store=tx.objectStore(DB_STORE),a=store.get(DB_KEY),b=store.get(DB_237_KEY);
            function decide(){
              if(!got237 || !gotNew || !got236)return;
              if(newValue!==undefined){result={record:newValue,created:false};return;}
              if((old237!==undefined && !isLosslessJson(old237)) || JSON.stringify(old237)!==source237.raw || (source236 && ((old236!==undefined && !isLosslessJson(old236)) || JSON.stringify(old236)!==source236.raw))){changed=true;tx.abort();return;}
              if(!migrated){result={record:undefined,created:false};return;}
              result={record:migrated,created:true};store.put(migrated,DB_KEY);
            }
            a.onsuccess=()=>{newValue=a.result;gotNew=true;decide();};b.onsuccess=()=>{old237=b.result;got237=true;decide();};
            if(source236){const c=store.get(DB_236_KEY);c.onsuccess=()=>{old236=c.result;got236=true;decide();};}
          }catch(error){reject(error);return;}
          tx.oncomplete=()=>resolve(result);tx.onerror=()=>{};tx.onabort=()=>reject(changed?Object.assign(new Error('source changed'),{sourceChanged:true}):tx.error || new Error('Не удалось создать копию презентации'));
        });
      }catch(error){if(!error.sourceChanged)throw error;}
    }
    throw new Error('Старая презентация изменяется. Повторите проверку.');
  }
  function sourceMarker(snapshot){return snapshot.record===undefined?null:{revision:snapshot.revision,fingerprint:snapshot.fingerprint};}
  function sameMarker(first,second){return first?.revision===second?.revision && first?.fingerprint===second?.fingerprint;}
  function preserveSourceCopy(copy){if(copy && !source236Recovery.some(item=>item.id===copy.id))source236Recovery.push({...copy,downloaded:false});}
  function preserveLegacyCopy(raw){
    try{const source=JSON.parse(raw);if(!validDocument(source))return;const slide={id:uid(),document:upgradeDocument(source)};preserveSourceCopy({id:uid(),origin:'3.5.235',name:'Выбранный старый черновик',deck:{schema:3,activeId:slide.id,slides:[slide]}});}catch(error){}
  }
  function syncPresentation(){if(shared)return;const item=presentations.find(value=>value.id===activePresentationId);if(item)item.deck=deck;}
  function recoveryHasChanges() {
    const active=deck.slides.find(slide=>slide.id===deck.activeId);if(active)active.document=doc;
    syncPresentation();
    try {return recoveryBaseline===null || JSON.stringify({presentations,activePresentationId})!==recoveryBaseline;}
    catch(error) {return true;}
  }
  function recoveryDecisionPending() {return writing || legacyChecking || source236DecisionPending || source237DecisionPending || !!source236PendingCopy || !!source237PendingCopy;}
  function importDecisionPending() {return source236DecisionPending || source237DecisionPending || !!source236PendingCopy || !!source237PendingCopy || (corrupt && writing);}
  function checkSource236() {
    if(shared || !ready || !db || source236Blocked)return Promise.resolve();
    if(source236Checking){source236Recheck=true;return source236Checking;}
    source236Checking=(async()=>{
      try {
        do {
          source236Recheck=false;
          const snap=await snapshot236(await readDatabase(db,DB_236_KEY)),marker=sourceMarker(snap);
          if(source236AckRaw!==undefined && source236Notice?.state==='pending')continue;
          if(!sameMarker(marker,source236Committed)) {
            if(snap.record===undefined){if(!source236Error){source236Error='Презентация 3.5.236 сейчас недоступна. Данные в этом окне сохранены отдельно.';if(container)render();}}
            else if(!source236Notice || source236Notice.fingerprint!==snap.fingerprint){source236Notice={...snap,valid:Number.isSafeInteger(snap.record?.revision) && snap.record.revision>0 && validDeck(snap.record.deck),state:'available'};source236Error='';if(container)render();}
          } else if(source236Notice?.state!=='pending') {if(source236Notice || source236Error){source236Notice=null;source236Error='';if(container)render();}}
        }while(source236Recheck);
      }catch(error){source236RecoverableBackup=error.sourceUnsupported?error.recoverable:null;source236Error=error.sourceUnsupported?'Запись 3.5.236 содержит данные, которые нельзя полностью сохранить в JSON. Исходная запись не изменена.':'Не удалось проверить изменения презентации 3.5.236. Повторите проверку; данные не изменены.';if(container)render();}
      finally{source236Checking=null;}
    })();
    return source236Checking;
  }
  function source237Collection(record) {
    if(!validSource237(record))return null;
    const source=Array.isArray(record.presentations)?record.presentations:[{id:'main',name:'Основная презентация',deck:record.deck}];
    const sourceActive=record.activePresentationId || 'main',items=[];let activeId='';
    for(const entry of source){const id=uid();items.push({id,name:'Копия 3.5.237: '+(entry.name || 'Презентация'),deck:upgradeDeck(entry.deck)});if(entry.id===sourceActive)activeId=id;}
    const active=items.find(entry=>entry.id===activeId);if(!active)return null;
    return {id:uid(),presentations:items,activePresentationId:activeId,deck:active.deck};
  }
  function preserveSource237Copy(copy) {if(copy && !source237Recovery.some(item=>item.id===copy.id))source237Recovery.push({...copy,downloaded:false});}
  function source237Backup(copy) {return {format:'fcrm-slide-deck-backup-v3',deck:copy.deck,presentations:copy.presentations,activePresentationId:copy.activePresentationId};}
  function checkSource237() {
    if(shared || !ready || !db || source237Blocked)return Promise.resolve();
    if(source237Checking){source237Recheck=true;return source237Checking;}
    source237Checking=(async()=>{
      try {
        do {
          source237Recheck=false;
          const snap=await snapshot237(await readDatabase(db,DB_237_KEY)),marker=sourceMarker(snap);
          if(source237AckRaw!==undefined && source237Notice?.state==='pending')continue;
          if(!sameMarker(marker,source237Committed)) {
            if(snap.record===undefined){if(!source237Error){source237Error='Презентации 3.5.237 сейчас недоступны. Данные в этом окне сохранены отдельно.';if(container)render();}}
            else if(!source237Notice || source237Notice.fingerprint!==snap.fingerprint){source237Notice={...snap,valid:validSource237(snap.record),state:'available'};source237Error='';if(container)render();}
          } else if(source237Notice?.state!=='pending') {if(source237Notice || source237Error){source237Notice=null;source237Error='';if(container)render();}}
        }while(source237Recheck);
      } catch(error) {
        source237RecoverableBackup=error.source237Unsupported?error.recoverable:null;
        source237Error=error.source237Unsupported?'Запись 3.5.237 содержит данные, которые нельзя полностью сохранить в JSON. Исходная запись не изменена.':'Не удалось проверить изменения презентаций 3.5.237. Повторите проверку; данные не изменены.';
        if(container)render();
      } finally {source237Checking=null;}
    })();return source237Checking;
  }
  async function chooseSource237(choice,expectedRaw,selectedRecord) {
    if(source237DecisionPending)return;
    const selectedCopy=choice==='copy'?source237Collection(selectedRecord):null;
    if(source236PendingCopy || source236DecisionPending){preserveSource237Copy(selectedCopy);source237Error='Сначала завершите перенос презентации 3.5.236. Выбранные презентации 3.5.237 можно скачать отдельно.';render();return;}
    source237DecisionPending=true;source237Notice=null;source237Error='Проверяем презентации 3.5.237 перед сохранением решения.';render();
    try {
      const snap=await snapshot237(await readDatabase(await openDatabase(),DB_237_KEY));
      if(snap.raw!==expectedRaw){preserveSource237Copy(selectedCopy);source237Error='Презентации 3.5.237 снова изменились. Проверьте обновлённую версию.';if(snap.record!==undefined)source237Notice={...snap,valid:validSource237(snap.record),state:'available'};return;}
      if(source237Blocked){
        const existing=await readDatabase(db);
        if(existing!==undefined){preserveSource237Copy(selectedCopy);source237Blocked=false;conflict=true;storageError='В другой вкладке уже создана презентация. Скачайте текущую и выбранную копии перед загрузкой сохранённой.';return;}
        expectedRevision=0;source237Blocked=false;
      }
      if(choice==='copy'){
        if(!selectedCopy || !validSource237(snap.record))throw new Error('invalid');
        syncPresentation();source237PendingCopy=selectedCopy;
      }
      source237Desired=sourceMarker(snap);source237AckRaw=snap.raw;source237Notice={...snap,valid:validSource237(snap.record),state:'pending'};source237Error='';
      if(corrupt)corruptRecoveryApproved=true;
      save();
    } catch(error){preserveSource237Copy(selectedCopy);source237Error='Не удалось проверить презентации 3.5.237. Данные текущего окна сохранены в памяти; повторите проверку.';}
    finally{source237DecisionPending=false;render();}
  }
  async function readLegacySnapshot() {
    const raw=localStorage.getItem(STORAGE_KEY);if(raw===null)return null;
    if(!globalThis.crypto?.subtle)throw new Error('Не удалось проверить старый черновик');
    const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
    const digest=[...new Uint8Array(bytes)].map(value=>value.toString(16).padStart(2,'0')).join('');
    let restored=null;try {const candidate=JSON.parse(raw);if(validDocument(candidate))restored=candidate;}catch(error){}
    return {raw,digest,document:restored,state:'available'};
  }
  function checkLegacyFresh(){
    if(shared || !ready || source236Blocked || legacyChecking || legacyNotice?.state==='pending')return Promise.resolve();
    if(legacyFreshPending){legacyFreshAgain=true;return legacyFreshPending;}
    legacyFreshPending=(async()=>{
      try{
        do{
          legacyFreshAgain=false;const legacy=await readLegacySnapshot(),known=expectedRevision===0 || expectedRevision===null?desiredLegacyDigest:committedLegacyDigest;
          if(legacy && legacy.digest!==known && legacyNotice?.state!=='pending'){
            if(!legacyNotice || legacyNotice.digest!==legacy.digest){legacyNotice=legacy;legacyCheckBlocked=true;saveFailed=true;storageError='Обнаружен изменённый старый черновик. Выберите, как с ним поступить.';if(container)render();}
          }
        }while(legacyFreshAgain);
      }catch(error){legacyCheckBlocked=true;saveFailed=true;legacyCheckError='Не удалось проверить старый черновик. Изменения остаются в этом окне до повторной проверки.';storageError=legacyCheckError;if(container)render();}
      finally{legacyFreshPending=null;}
    })();return legacyFreshPending;
  }
  function restoreLegacy(snapshot) {
    if(!snapshot)return;
    if(!snapshot.document){corruptBackup=snapshot.raw;corruptSource='legacy';throw new Error('Формат черновика не распознан');}
    doc=upgradeDocument(snapshot.document);firstSlide={id:uid(),document:doc};deck={schema:3,activeId:firstSlide.id,slides:[firstSlide]};
    saved=true;initialNote='Черновик восстановлен в этом браузере';
  }
  function corruptStatusText() {
    return corruptSource==='legacy'?'Не удалось прочитать старый черновик. Исходная запись сохранена.':'Не удалось прочитать текущие сохранённые презентации. Исходная запись сохранена.';
  }
  async function initialize() {
    try {
      let database,record;
      try {database=await openDatabase();}catch(error){source236Blocked=true;source236Error='Локальное хранилище недоступно. После восстановления доступа повторите проверку 3.5.236.';throw error;}
      try {record=(await bootstrap237(database)).record;}catch(error){
        if(error.source237Snapshot || error.source237Unsupported){
          source237Blocked=true;source237RecoverableBackup=error.source237Unsupported?error.recoverable:null;source237Error=error.source237Unsupported?'Запись 3.5.237 содержит данные, которые нельзя полностью сохранить в JSON. Исходная запись не изменена.':'Презентации 3.5.237 повреждены. Скачайте исходную запись и выберите, как продолжить.';
          if(error.source237Snapshot)source237Notice={...error.source237Snapshot,valid:false,state:'available'};
        }else{
          source236Blocked=true;source236RecoverableBackup=error.sourceUnsupported?error.recoverable:null;source236Error=error.sourceUnsupported?'Запись 3.5.236 содержит данные, которые нельзя полностью сохранить в JSON. Исходная запись не изменена.':error.sourceSnapshot?'Презентация 3.5.236 повреждена. Скачайте исходную запись и выберите, как продолжить.':'Не удалось проверить презентацию 3.5.236. Повторите проверку; исходные данные сохранены.';
          if(error.sourceSnapshot)source236Notice={...error.sourceSnapshot,valid:false,state:'available'};
        }
        try {const legacy=await readLegacySnapshot();if(legacy){legacyNotice=legacy;legacyCheckBlocked=true;}}
        catch(legacyError){legacyCheckBlocked=true;legacyCheckError='Не удалось проверить старый черновик. Повторите проверку; исходная запись сохранена.';}
        throw error;
      }
      if(record!==undefined) {
        try {unsupportedRecord=!isLosslessJson(record);if(!unsupportedRecord)JSON.stringify(record);}catch(error){unsupportedRecord=true;}
        if(unsupportedRecord || !record || !Number.isSafeInteger(record.revision) || record.revision<1 || !validDeck(record.deck) || !validPresentations(record)) {
          corrupt=true;corruptSource='database';
          if(unsupportedRecord){
            // JSON cannot faithfully represent arbitrary structured-clone data.
            // Offer a separate working backup only when every presentation in
            // the record can be serialized; never label it as the full record.
            try{if(validDeck(record?.deck) && validPresentations(record) && isLosslessJson(record.deck) && (record.presentations===undefined || record.presentations.every(item=>isLosslessJson(item)))){const backup={format:'fcrm-slide-deck-backup-v3',deck:upgradeDeck(record.deck)};if(record.presentations!==undefined){backup.presentations=record.presentations.map(item=>({...item,deck:upgradeDeck(item.deck)}));backup.activePresentationId=record.activePresentationId;const active=backup.presentations.find(item=>item.id===backup.activePresentationId);if(active)active.deck=backup.deck;}recoverableRecordBackup=JSON.stringify(backup,null,2);}}catch(error){recoverableRecordBackup=null;}
          } else try {corruptBackup=JSON.stringify(record,null,2);}catch(error){corruptBackup=null;}
          // A damaged record cannot be trusted to carry a meaningful revision.
          // Compare its complete original bytes in the replacement transaction.
          if(!unsupportedRecord)try {expectedRevision={corrupt:JSON.stringify(record),revision:record?.revision};}catch(error){expectedRevision=null;}
          try {legacyNotice=await readLegacySnapshot();legacyCheckBlocked=!!legacyNotice;}
          catch(error){legacyCheckBlocked=true;legacyCheckError='Не удалось проверить старый черновик. Исходные данные сохранены; повторите проверку.';}
          throw new Error('Формат презентации не распознан');
        }
        adoptRecord(record);
        committedLegacyDigest=record.legacyDigest ?? null;desiredLegacyDigest=committedLegacyDigest;
        saved=true;initialNote='Презентация восстановлена в этом браузере';
        try {
          const legacy=await readLegacySnapshot();
          if(legacy && (record.legacyDigest===undefined || legacy.digest!==record.legacyDigest)){legacyNotice=legacy;legacyCheckBlocked=true;storageError='Выберите, как поступить со старым черновиком, прежде чем сохранять презентацию.';}
        } catch(error) {legacyCheckBlocked=true;saveFailed=true;storageError='Не удалось проверить старый черновик. Изменения останутся в этом окне до повторной проверки.';legacyCheckError=storageError;}
      } else {
        expectedRevision=0;
        let legacy;
        try {legacy=await readLegacySnapshot();}catch(error){legacyCheckBlocked=true;throw error;}
        desiredLegacyDigest=legacy?.digest ?? null;
        try {restoreLegacy(legacy);} catch(error) {corrupt=true;legacyNotice=legacy;legacyCheckBlocked=!!legacy;throw error;}
      }
    } catch(error) {
      if((source236Blocked || source237Blocked) && expectedRevision===null && !legacyNotice && !legacyCheckBlocked){
        try{const legacy=await readLegacySnapshot();if(legacy?.document){desiredLegacyDigest=legacy.digest;restoreLegacy(legacy);}else if(legacy){legacyNotice=legacy;legacyCheckBlocked=true;}}
        catch(legacyError){legacyCheckBlocked=true;legacyCheckError='Не удалось проверить старый черновик. Повторите проверку; исходная запись сохранена.';}
      }
      if(!corrupt && expectedRevision===null && !source236Blocked && !source237Blocked) {
        try {
          const legacy=await readLegacySnapshot();desiredLegacyDigest=legacy?.digest ?? null;
          try {restoreLegacy(legacy);}catch(legacyError){corrupt=true;legacyNotice=legacy;legacyCheckBlocked=!!legacy;}
        } catch(legacyError) {legacyCheckBlocked=true;}
      }
      saved=false;saveFailed=true;
      storageError=source237Blocked?source237Error:source236Blocked?source236Error:unsupportedRecord?'Запись содержит данные, которые нельзя полностью сохранить в JSON. Исходная запись сохранена в браузере и не будет заменена.':corrupt?corruptStatusText():
        legacyCheckBlocked?'Не удалось проверить старый черновик. Изменения останутся в этом окне; повторите проверку перед сохранением.':
        'Локальное хранилище недоступно. Изменения останутся в этом окне; повторите сохранение.';
      initialNote='Не удалось восстановить презентацию';
    } finally {
      if(!presentations.length)presentations=[{id:'main',name:'Основная презентация',deck}];
      if(corrupt){syncPresentation();try{recoveryBaseline=JSON.stringify({presentations,activePresentationId});}catch(error){recoveryBaseline=null;}}
      ready=true;render();if(collectJiraTasks(deck,window.location.origin).enabled)void refreshJiraStatuses();if(!source236Blocked)checkSource236();if(!source237Blocked)checkSource237();
    }
  }
  window.addEventListener('beforeunload', event => { if ((shared && (sharedError || shared.status==='Сохранение…')) || (!saved && localRevision>savedRevision) || (detachedCorruptBackup && !corruptBackupDownloaded) || source236DecisionPending || source236PendingCopy || source237DecisionPending || source237PendingCopy || legacyChecking || source236Recovery.some(item=>!item.downloaded) || source237Recovery.some(item=>!item.downloaded)) { event.preventDefault(); event.returnValue = ''; } });
  function save() {
    if(shared){if(!sharedClient?.selected || sharedError)return;const active=deck.slides.find(slide=>slide.id===deck.activeId);if(active)active.document=doc;sharedError='';const snapshot=JSON.parse(JSON.stringify(doc));shared.failedDocument=snapshot;shared.pending=(shared.pending || 0)+1;sharedClient.save(snapshot).then(()=>{if(shared && !sharedError && shared.pending===1)shared.status='Сохранено в общей презентации';}).catch(error=>{sharedError='Не удалось сохранить: '+error.message+'. Проверьте и скачайте локальную копию перед выходом.';render();}).finally(()=>{if(shared){shared.pending=Math.max(0,(shared.pending || 1)-1);updateStatus();}});shared.status='Сохранение…';updateStatus();return;}
    exportErrors=[];container?.querySelector('[data-se-export-errors]')?.remove();
    const active=deck.slides.find(slide=>slide.id===deck.activeId);if(active)active.document=doc;
    localRevision++;saved=false;saveFailed=false;
    syncPresentation();
    if (!conflict && (!corrupt || corruptRecoveryApproved) && !legacyCheckBlocked && !source236Blocked && !source237Blocked) { storageError='';pumpSave(); }
    else if(source237Blocked){saveFailed=true;storageError=source237Error || 'Не удалось проверить презентации 3.5.237. Изменения остаются в этом окне.';}
    else if(source236Blocked){saveFailed=true;storageError=source236Error || 'Не удалось проверить презентацию 3.5.236. Изменения остаются в этом окне.';}
    else if(legacyCheckBlocked){saveFailed=true;storageError=legacyChecking?'Проверяем старый черновик. Изменения остаются в этом окне.':legacyNotice?.state==='available'?'Выберите, как поступить со старым черновиком, прежде чем сохранять презентацию.':'Не удалось проверить старый черновик. Изменения остаются в этом окне; повторите проверку перед сохранением.';}
    updateStatus();checkSource236();checkSource237();
  }
  function pumpSave() {
    if (!ready || writing || conflict || (corrupt && !corruptRecoveryApproved) || saveFailed || legacyCheckBlocked || legacyChecking || source236Blocked || source237Blocked || localRevision===savedRevision) return;
    if (!db || expectedRevision===null) {saveFailed=true;storageError='Локальное хранилище недоступно. Изменения остаются в этом окне; повторите сохранение.';updateStatus();return;}
    let snapshot,snapshotPresentations;const pendingCopy=source236PendingCopy,pending237=source237PendingCopy;
    try {syncPresentation();snapshot=JSON.parse(JSON.stringify(pending237?.deck || pendingCopy?.deck || deck));snapshotPresentations=JSON.parse(JSON.stringify(presentations));if(pendingCopy)snapshotPresentations.push(JSON.parse(JSON.stringify(pendingCopy)));if(pending237)snapshotPresentations.push(...JSON.parse(JSON.stringify(pending237.presentations)));}catch(error){saveFailed=true;if(source236AckRaw!==undefined || source237AckRaw!==undefined)corruptRecoveryApproved=false;if(source236PendingCopy){preserveSourceCopy(source236PendingCopy);source236PendingCopy=null;source236AckRaw=undefined;source236Desired=source236Committed;source236Notice=null;}if(source237PendingCopy){preserveSource237Copy(source237PendingCopy);source237PendingCopy=null;source237AckRaw=undefined;source237Desired=source237Committed;source237Notice=null;}storageError='Не удалось подготовить сохранение. Изменения остаются в этом окне.';updateStatus();if(container)render();checkSource236();checkSource237();return;}
    const thisRevision=localRevision, expected=expectedRevision, expectedRecordGeneration=expectedGeneration, expectedRecordBytes=expectedRecordRaw, snapshotLegacyDigest=desiredLegacyDigest, snapshotSource=source236Desired, expectedSourceRaw=source236AckRaw, snapshotSource237=source237Desired, expectedSource237Raw=source237AckRaw, snapshotActivePresentation=pending237?.activePresentationId || pendingCopy?.id || activePresentationId, expectedCorruptRecovery=corrupt && corruptRecoveryApproved, replacingDamagedRecord=typeof expected==='object' && expected!==null, priorRevision=typeof expected==='number'?expected:expected?.revision, rollover=!(Number.isSafeInteger(priorRevision) && priorRevision>=0 && priorRevision<Number.MAX_SAFE_INTEGER), nextRevision=rollover?1:priorRevision+1, nextGeneration=(replacingDamagedRecord || rollover || typeof expectedRecordGeneration!=='string' || !expectedRecordGeneration)?(globalThis.crypto?.randomUUID?.() || uid()):expectedRecordGeneration;
    const nextRecord={revision:nextRevision,generation:nextGeneration,deck:snapshot,legacyDigest:snapshotLegacyDigest,source236:snapshotSource,source237:snapshotSource237,presentations:snapshotPresentations,activePresentationId:snapshotActivePresentation};
    let nextRecordRaw;try{nextRecordRaw=JSON.stringify(nextRecord);}catch(error){saveFailed=true;storageError='Не удалось подготовить сохранение. Изменения остаются в этом окне.';updateStatus();return;}writing=true;updateStatus();
    let tx,wasConflict=false,sourceChanged=false,source237Changed=false;
    try {
      tx=db.transaction(DB_STORE,'readwrite');
      const store=tx.objectStore(DB_STORE),request=store.get(DB_KEY);
      request.onsuccess=()=>{
        try {
          const old=request.result,actual=old===undefined?0:old?.revision;
          const matches=old===undefined ? !replacingDamagedRecord && actual===expected && expectedRecordBytes===undefined : isLosslessJson(old) && (replacingDamagedRecord ? JSON.stringify(old)===expected.corrupt : actual===expected && old.generation===expectedRecordGeneration && expectedRecordBytes!==undefined && JSON.stringify(old)===expectedRecordBytes);
          if(!matches){wasConflict=true;tx.abort();return;}
          const put=()=>store.put(nextRecord,DB_KEY);
          const check237=()=>{if(expectedSource237Raw===undefined){put();return;}const source=store.get(DB_237_KEY);source.onsuccess=()=>{try{if(!isLosslessJson(source.result) || JSON.stringify(source.result)!==expectedSource237Raw){source237Changed=true;tx.abort();return;}put();}catch(error){tx.abort();}};};
          if(expectedSourceRaw!==undefined){const source=store.get(DB_236_KEY);source.onsuccess=()=>{try{if(!isLosslessJson(source.result) || JSON.stringify(source.result)!==expectedSourceRaw){sourceChanged=true;tx.abort();return;}check237();}catch(error){tx.abort();}};}
          else check237();
        } catch(error) {tx.abort();}
      };
    } catch(error) {
      writing=false;saveFailed=true;if(expectedSourceRaw!==undefined || expectedSource237Raw!==undefined)corruptRecoveryApproved=false;
      if(source236PendingCopy){preserveSourceCopy(source236PendingCopy);source236PendingCopy=null;source236AckRaw=undefined;source236Desired=source236Committed;source236Notice=null;}
      if(source237PendingCopy){preserveSource237Copy(source237PendingCopy);source237PendingCopy=null;source237AckRaw=undefined;source237Desired=source237Committed;source237Notice=null;}
      storageError='Не удалось сохранить презентацию. Изменения остаются в этом окне; повторите проверку.';updateStatus();if(container)render();checkSource236();checkSource237();return;
    }
    tx.oncomplete=()=>{
      writing=false;expectedRevision=nextRevision;expectedGeneration=nextGeneration;expectedRecordRaw=nextRecordRaw;savedRevision=thisRevision;
      if(expectedCorruptRecovery){corrupt=false;corruptRecoveryApproved=false;corruptBackup=null;recoverableRecordBackup=null;detachedCorruptBackup=false;corruptBackupDownloaded=false;}
      committedLegacyDigest=snapshotLegacyDigest;
      source236Committed=snapshotSource;source237Committed=snapshotSource237;
      if(expectedSource237Raw!==undefined && source237AckRaw===expectedSource237Raw){
        source237AckRaw=undefined;if(source237Notice?.state==='pending')source237Notice=null;
        if(pending237 && source237PendingCopy?.id===pending237.id){presentations.push(...source237PendingCopy.presentations);activePresentationId=source237PendingCopy.activePresentationId;deck=source237PendingCopy.deck;doc=deck.slides.find(slide=>slide.id===deck.activeId).document;selected=null;activeTableRow=null;source237PendingCopy=null;}
      }
      if(expectedSourceRaw!==undefined && source236AckRaw===expectedSourceRaw){
        source236AckRaw=undefined;if(source236Notice?.state==='pending')source236Notice=null;
        if(pendingCopy && source236PendingCopy?.id===pendingCopy.id){presentations.push(source236PendingCopy);activePresentationId=source236PendingCopy.id;deck=source236PendingCopy.deck;doc=deck.slides.find(slide=>slide.id===deck.activeId).document;selected=null;activeTableRow=null;source236PendingCopy=null;}
      }
      if(legacyNotice?.state==='pending' && legacyNotice.digest===committedLegacyDigest) {
        const decision=legacyNotice.decision;legacyNotice=null;
        setMessage(decision==='restored'?'Старый черновик восстановлен.':decision==='added'?'Старый черновик добавлен отдельным слайдом.':'Старый черновик не перенесён; исходная запись сохранена.');
        if(container)render();
      }
      saved=localRevision===savedRevision;storageError='';if(container && (expectedSourceRaw!==undefined || expectedSource237Raw!==undefined || expectedCorruptRecovery))render();else updateStatus();checkSource236();checkSource237();checkLegacyFresh();if(!saved)pumpSave();
    };
    const failed=()=>{
      writing=false;saved=false;saveFailed=true;if(wasConflict || sourceChanged || source237Changed || expectedSourceRaw!==undefined || expectedSource237Raw!==undefined)corruptRecoveryApproved=false;
      if(source236PendingCopy){preserveSourceCopy(source236PendingCopy);source236PendingCopy=null;source236AckRaw=undefined;source236Desired=source236Committed;source236Notice=null;}
      if(source237PendingCopy){preserveSource237Copy(source237PendingCopy);source237PendingCopy=null;source237AckRaw=undefined;source237Desired=source237Committed;source237Notice=null;}
      if(wasConflict){source236AckRaw=undefined;source236Desired=source236Committed;source236Notice=null;conflict=true;storageError='Презентация изменилась в другой вкладке. Ваши изменения не перезаписаны: скачайте свою копию перед загрузкой сохранённой версии.';}
      else if(sourceChanged){source236Desired=source236Committed;source236AckRaw=undefined;source236Notice=null;storageError='Презентация 3.5.236 снова изменилась. Выберите обновлённую версию; текущие данные остаются в памяти.';checkSource236();}
      else if(source237Changed){source237Desired=source237Committed;source237AckRaw=undefined;source237Notice=null;storageError='Презентации 3.5.237 снова изменились. Выберите обновлённую версию; текущие данные остаются в памяти.';checkSource237();}
      else {storageError='Не удалось сохранить презентацию. Изменения остаются в этом окне; освободите место и повторите проверку.';checkSource236();checkSource237();}
      updateStatus();if(container)render();
    };
    tx.onabort=failed;tx.onerror=()=>{};
  }
  async function retrySave() {
    if(conflict || (corrupt && !corruptRecoveryApproved))return;
    if(source237Blocked || source236Blocked){await retrySource236();return;}
    if(legacyCheckBlocked) {await recheckLegacy();return;}
    try {
      const database=await openDatabase();
      if(expectedRevision===null) {
        const record=await readDatabase(database);
        if(record!==undefined){conflict=true;storageError='В хранилище есть другая версия. Скачайте свою копию перед её загрузкой.';render();return;}
        expectedRevision=0;
      }
      saveFailed=false;storageError='';if(localRevision===savedRevision){localRevision++;saved=false;}
      updateStatus();pumpSave();
    } catch(error) {saveFailed=true;storageError='Хранилище по-прежнему недоступно. Данные остаются в этом окне.';updateStatus();}
  }
  async function retrySource236() {
    if(source236Retrying)return;
    source236Retrying=true;storageError='Проверяем презентации и старый черновик…';updateStatus();
    try {
      const database=await openDatabase(),boot=await bootstrap237(database),record=boot.record;
      if(record!==undefined && (!record || !Number.isSafeInteger(record.revision) || !validDeck(record.deck) || !validPresentations(record)))throw new Error('Формат презентации не распознан');
      let legacy=null,legacyError=null;
      if(legacyNotice?.state!=='pending')try{legacy=await readLegacySnapshot();}catch(error){legacyError=error;}
      syncPresentation();
      const wasEdited=localRevision>savedRevision,previousActive=activePresentationId,previous=wasEdited?JSON.parse(JSON.stringify(presentations)):[];
      if(record!==undefined && !boot.created && wasEdited && expectedRevision===null){source236Blocked=false;source236Error='';source237Blocked=false;source237Error='';conflict=true;saveFailed=true;storageError='В другой вкладке уже создана презентация. Скачайте свою копию перед загрузкой сохранённой.';render();return;}
      if(record!==undefined){
        adoptRecord(record);committedLegacyDigest=record.legacyDigest ?? null;desiredLegacyDigest=committedLegacyDigest;
        if(wasEdited){
          const used=new Set(presentations.map(item=>item.id));let retainedActive='';
          for(const old of previous){const id=used.has(old.id)?uid():old.id;used.add(id);const retained={...old,id,name:'Несохранённая копия: '+(old.name || 'Презентация')};presentations.push(retained);if(old.id===previousActive)retainedActive=id;}
          const retained=presentations.find(item=>item.id===retainedActive);if(!retained)throw new Error('Активная копия не найдена');activePresentationId=retained.id;deck=retained.deck;doc=deck.slides.find(slide=>slide.id===deck.activeId).document;saved=false;
        }else {saved=true;initialNote='Презентация восстановлена в этом браузере';}
        if(legacyNotice?.state==='pending')desiredLegacyDigest=legacyNotice.digest;
        else if(legacyError){legacyCheckBlocked=true;legacyCheckError='Не удалось проверить старый черновик. Повторите проверку; исходная запись сохранена.';}
        else{legacyCheckError='';legacyNotice=legacy && (record.legacyDigest===undefined || legacy.digest!==record.legacyDigest)?legacy:null;legacyCheckBlocked=!!legacyNotice;}
      } else {
        expectedRevision=0;
        if(legacyError){legacyCheckBlocked=true;legacyCheckError='Не удалось проверить старый черновик. Повторите проверку; исходная запись сохранена.';}
        else if(legacy && (wasEdited || !legacy.document)){legacyNotice=legacy;legacyCheckBlocked=true;}
        else if(legacy){desiredLegacyDigest=legacy.digest;restoreLegacy(legacy);presentations=[{id:'main',name:'Основная презентация',deck}];activePresentationId='main';}
        else initialNote='Новый слайд';
      }
      source236Blocked=false;source236Error='';source237Blocked=false;source237Error='';saveFailed=legacyCheckBlocked;storageError=legacyCheckBlocked?(legacyCheckError || 'Выберите, как поступить со старым черновиком, прежде чем сохранять презентацию.'):'';
      if(wasEdited && !legacyCheckBlocked)pumpSave();render();checkSource236();checkSource237();
    }catch(error){
      if(error.source237Snapshot || error.source237Unsupported){
        source237Blocked=true;saveFailed=true;source237RecoverableBackup=error.source237Unsupported?error.recoverable:null;
        source237Error=error.source237Unsupported?'Запись 3.5.237 содержит данные, которые нельзя полностью сохранить в JSON. Исходная запись не изменена.':'Презентации 3.5.237 повреждены. Скачайте исходную запись и выберите, как продолжить.';
        if(error.source237Snapshot)source237Notice={...error.source237Snapshot,valid:false,state:'available'};
        storageError=source237Error;render();return;
      }
      source236Blocked=true;saveFailed=true;
      if(error.sourceSnapshot){
        source236Notice={...error.sourceSnapshot,valid:false,state:'available'};
        if(!legacyNotice){try{const legacy=await readLegacySnapshot();if(legacy){legacyNotice=legacy;legacyCheckBlocked=true;legacyCheckError='';}}catch(legacyError){legacyCheckBlocked=true;legacyCheckError='Не удалось проверить старый черновик. Повторите проверку; исходная запись сохранена.';}}
      }
      source236RecoverableBackup=error.sourceUnsupported?error.recoverable:null;source236Error=error.sourceUnsupported?'Запись 3.5.236 содержит данные, которые нельзя полностью сохранить в JSON. Исходная запись не изменена.':error.sourceSnapshot?'Презентация 3.5.236 повреждена. Скачайте исходную запись и выберите, как продолжить.':'Не удалось проверить презентацию 3.5.236. Повторите проверку; исходные данные сохранены.';storageError=source236Error;render();
    }finally{source236Retrying=false;}
  }
  async function chooseSource236(choice,expectedRaw,selectedRecord) {
    if(source236DecisionPending)return;
    const selectedCopy=choice==='copy' && selectedRecord && validDeck(selectedRecord.deck)?{id:uid(),origin:'3.5.236',name:'Выбранная копия презентации 3.5.236',deck:upgradeDeck(selectedRecord.deck)}:null;
    if(source237PendingCopy || source237DecisionPending){preserveSourceCopy(selectedCopy);source236Error='Сначала завершите перенос презентаций 3.5.237. Выбранную презентацию 3.5.236 можно скачать отдельно.';render();return;}
    source236DecisionPending=true;source236Notice=null;source236Error='Проверяем презентацию 3.5.236 перед сохранением решения.';render();
    try {
      const snap=await snapshot236(await readDatabase(await openDatabase(),DB_236_KEY));
      if(snap.raw!==expectedRaw){preserveSourceCopy(selectedCopy);source236Error='Презентация 3.5.236 снова изменилась. Проверьте обновлённую версию.';if(snap.record!==undefined)source236Notice={...snap,valid:Number.isSafeInteger(snap.record?.revision) && snap.record.revision>0 && validDeck(snap.record.deck),state:'available'};return;}
      if(source236Blocked){
        const existing=await readDatabase(db);
        if(existing!==undefined){preserveSourceCopy(selectedCopy);source236Blocked=false;conflict=true;storageError='В другой вкладке уже создана презентация. Скачайте текущую и выбранную копии перед загрузкой сохранённой.';return;}
        expectedRevision=0;source236Blocked=false;
      }
      if(choice==='copy'){
        if(!selectedCopy || !snap.record || !validDeck(snap.record.deck))throw new Error('invalid');
        syncPresentation();source236PendingCopy=selectedCopy;
      }
      source236Desired=sourceMarker(snap);source236AckRaw=snap.raw;source236Notice={...snap,valid:!!snap.record && validDeck(snap.record.deck),state:'pending'};source236Error='';
      if(corrupt)corruptRecoveryApproved=true;
      save();
    }catch(error){preserveSourceCopy(selectedCopy);source236Error='Не удалось проверить презентацию 3.5.236. Данные текущего окна сохранены в памяти; повторите проверку.';}
    finally{source236DecisionPending=false;render();}
  }
  async function recoverBlockedLegacy(expectedRaw){
    if(legacyChecking)return;
    legacyChecking=true;legacyCheckBlocked=true;legacyNotice=null;legacyCheckError='';render();
    try{
      const notice=await readLegacySnapshot();
      if(!notice || notice.raw!==expectedRaw){preserveLegacyCopy(expectedRaw);legacyNotice=notice;legacyCheckBlocked=true;setMessage('Старый черновик изменился. Проверьте обновлённую версию и подтвердите выбор снова.','error');return;}
      if(!notice.document)throw new Error('invalid');
      const restored=upgradeDocument(notice.document),slide={id:uid(),document:restored};
      if(localRevision===0){doc=restored;firstSlide=slide;deck={schema:3,activeId:slide.id,slides:[slide]};}
      else {deck.slides.push(slide);deck.activeId=slide.id;doc=restored;}
      selected=null;activeTableRow=null;legacyCheckBlocked=false;desiredLegacyDigest=notice.digest;notice.state='pending';notice.decision='restored';legacyNotice=notice;save();
    }catch(error){preserveLegacyCopy(expectedRaw);legacyCheckBlocked=true;legacyCheckError='Не удалось проверить старый черновик. Повторите проверку; исходная запись сохранена.';}
    finally{legacyChecking=false;if(!legacyCheckBlocked && !source236Blocked && !saveFailed && localRevision>savedRevision)pumpSave();render();}
  }
  function updateStatus() {
    if (!container) return;
    if(shared){const el=container.querySelector('[data-se-save]');if(el){el.textContent=sharedError || shared.status || 'Общая презентация';el.classList.toggle('se-error',!!sharedError);}return;}
    const el = container.querySelector('[data-se-save]');
    if (el) { const unsavedCopy=source236Recovery.some(item=>!item.downloaded) || source237Recovery.some(item=>!item.downloaded);el.textContent = source236DecisionPending || source237DecisionPending?'Проверяем выбранную презентацию…':storageError || (unsavedCopy?'Выбранная копия не сохранена; скачайте её.':source237Error || source236Error || (saved ? 'Сохранено в этом браузере' : writing || localRevision>savedRevision ? 'Сохранение…' : initialNote)); el.classList.toggle('se-error',!!(storageError || source236Error || source237Error || unsavedCopy) && !source236DecisionPending && !source237DecisionPending); }
    const retry = container.querySelector('[data-se-retry]'); if (retry) {retry.hidden = !storageError || (corrupt && !corruptRecoveryApproved) || conflict;retry.disabled=legacyChecking;}
    const notice = container.querySelector('[data-se-font-notice]'); if (notice) { notice.hidden = !fontWarning; notice.textContent = fontWarning; }
    fitCanvas();scheduleFit();
  }
  function installFonts() {
    if (!document.getElementById('fcrm-slide-fonts')) {
      const style = document.createElement('style'); style.id = 'fcrm-slide-fonts';
      style.textContent =
        '@font-face{font-family:"FCRM Slide Text";src:local("GT Eesti Pro Text Light");font-style:normal;font-weight:300;}' +
        '@font-face{font-family:"FCRM Slide Text";src:local("GT Eesti Pro Text"),local("GT Eesti Pro Text Book");font-style:normal;font-weight:400;}' +
        '@font-face{font-family:"FCRM Slide Text";src:local("GT Eesti Pro Text Bold");font-style:normal;font-weight:700;}' +
        '@font-face{font-family:"FCRM Slide Display";src:local("GT Eesti Pro Display Light");font-style:normal;font-weight:300;}' +
        '@font-face{font-family:"FCRM Slide Display";src:local("GT Eesti Pro Display");font-style:normal;font-weight:400;}' +
        '@font-face{font-family:"FCRM Slide Display";src:local("GT Eesti Pro Display Bold");font-style:normal;font-weight:700;}';
      document.head.appendChild(style);
    }
    if (!document.fonts || !document.fonts.load) return;
    const requests = ['300 40px "FCRM Slide Text"','400 40px "FCRM Slide Text"','700 40px "FCRM Slide Text"',
      '300 16px "FCRM Slide Display"','400 16px "FCRM Slide Display"','700 18px "FCRM Slide Display"'];
    fontsReady = Promise.all(requests.map(request => document.fonts.load(request,'Планы CRM').catch(() => []))).then(results => {
      fontWarning = results.every(found => found.length) ? '' : 'GT Eesti недоступен в браузере: используется системная замена. Предпросмотр и PDF используют одинаковый шрифт.';
      updateStatus(); redraw();
    });
  }
  function find(id) {
    function visit(list,column,parent,depth) {
      for (let index=0; index<list.length; index++) {
        const item=list[index];
        if (item.id === id) return {item,list,index,column,parent,depth};
        if (item.type === 'group') {
          const nested=visit(item.children || [],column,item,depth+1);
          if (nested) return nested;
        }
      }
      return null;
    }
    for (let column=0; column<doc.columns.length; column++) {
      const result=visit(doc.columns[column],column,null,0); if (result) return result;
    }
    return null;
  }
  function moveDestinations(found) {
    const result=[],height=node=>node.type==='group' && node.children?.length?1+Math.max(...node.children.map(height)):0;
    const maxHeight=height(found.item);
    function visit(list,column,path,blocked){for(const node of list){if(node.type!=='group')continue;const inside=blocked || node===found.item,depth=path.length;const label=[...path,node.title || 'Без названия'].join(' / ');if(!inside && node!==found.parent && depth+1+maxHeight<=32)result.push({value:'group:'+node.id,label:'Колонка '+(column+1)+' · '+label});visit(node.children || [],column,[...path,node.title || 'Без названия'],inside);}}
    doc.columns.forEach((column,index)=>visit(column,index,[],false));return result;
  }
  function moveItem(found,value) {
    if(!found || typeof value!=='string')return false;
    let target=null,inside=false;
    if(value.startsWith('column:')){const n=Number(value.slice(7));if(!Number.isInteger(n) || !doc.columns[n] || (!found.parent && found.column===n))return false;target=doc.columns[n];}
    else if(value.startsWith('group:')){if(!moveDestinations(found).some(option=>option.value===value))return false;const group=find(value.slice(6));if(!group || group.item.type!=='group')return false;target=group.item.children ||= [];inside=true;}
    if(!target)return false;
    found.list.splice(found.index,1);if(found.item.type==='card' && inside)found.item.type='island';else if(found.item.type==='island' && !inside)found.item.type='card';target.push(found.item);return true;
  }
  let dragState=null;
  function dropElement(sourceId,targetId,column,after=false,inside=false) {
    const source=find(sourceId),target=targetId?find(targetId):null;if(!source || (targetId && !target) || target?.item===source.item)return false;
    function contains(node,wanted){return node===wanted || (node.type==='group' && (node.children || []).some(child=>contains(child,wanted)));}
    if(target && contains(source.item,target.item))return false;
    const height=node=>node.type==='group' && node.children?.length?1+Math.max(...node.children.map(height)):0;
    let list,index,parent,depth;
    if(target && inside && target.item.type==='group'){parent=target.item;list=parent.children ||= [];index=list.length;depth=target.depth+1;}
    else if(target){parent=target.parent;list=target.list;index=target.index+(after?1:0);depth=target.depth;}
    else {if(!Number.isInteger(column) || !doc.columns[column])return false;list=doc.columns[column];index=list.length;parent=null;depth=0;}
    if(depth+height(source.item)>31)return false;
    if(list===source.list && source.index<index)index--;
    if(list===source.list && index===source.index)return false;
    source.list.splice(source.index,1);if(source.item.type==='card' && parent)source.item.type='island';else if(source.item.type==='island' && !parent)source.item.type='card';
    list.splice(index,0,source.item);selected=source.item.id;activeTableRow=null;save();render();return true;
  }
  function dropEntity(ownerId,entityId,kind,targetOwnerId,targetEntityId,after=false) {
    if(!['links','tasks','badge'].includes(kind))return false;
    const source=find(ownerId)?.item,target=find(targetOwnerId)?.item,field=kind==='badge'?'badges':kind;
    if(!source || !target || !['group','card','island'].includes(target.type) || (kind!=='badge' && !['card','island'].includes(target.type)))return false;
    const from=source[field],sourceIndex=from?.findIndex(value=>value.id===entityId) ?? -1;if(sourceIndex<0)return false;
    const to=target[field] || [],targetIndex=targetEntityId?to.findIndex(value=>value.id===targetEntityId):-1;if(targetEntityId && targetIndex<0)return false;
    const entity=from[sourceIndex],reference=targetIndex>=0?to[targetIndex]:null;
    if(reference===entity)return false;
    let index=reference?targetIndex+(after?1:0):to.length;
    if(from===to && sourceIndex<index)index--;
    const nextPosition=reference && kind==='badge'?(reference.position || 'top'):null;
    const nextPlacement=reference && kind==='links'?(reference.placement || 'content'):null;
    if(from===to && index===sourceIndex && (!nextPosition || (entity.position || 'top')===nextPosition) && (!nextPlacement || (entity.placement || 'content')===nextPlacement))return false;
    from.splice(sourceIndex,1);if(!target[field])target[field]=to;if(nextPosition)entity.position=nextPosition;if(nextPlacement)entity.placement=nextPlacement;to.splice(index,0,entity);
    selected=target.id;selectedEntityId=entity.id;selectedEntityKind=kind;inspectorTab='content';if(kind==='badge')activeBadgeId=entity.id;else activeEntityId=entity.id;sectionState.set(sectionKey(target,field==='badges'?'badge':field),true);save();render();return true;
  }
  function slideTransferOptions(transfer){
    const slide=deck.slides.find(value=>value.id===transfer.slideId);if(!slide || slide.id===deck.activeId || slide.document.template==='cover')return [];
    const source=transfer.kind==='element'?find(transfer.id)?.item:null,height=node=>node?.type==='group' && node.children?.length?1+Math.max(...node.children.map(height)):0,maxHeight=source?height(source):0;
    const result=[];if(transfer.kind==='element')slide.document.columns.forEach((_,i)=>result.push({value:'column:'+i,label:'Колонка '+(i+1)}));
    function visit(list,column,path){for(const node of list){const name=node.title || 'Без названия',next=[...path,name];if(transfer.kind==='element' && node.type==='group' && path.length+1+maxHeight<=31)result.push({value:'item:'+node.id,label:'Колонка '+(column+1)+' · Группа: '+next.join(' / ')});else if(transfer.kind==='entity' && ((transfer.entityKind==='badge' && ['group','card','island'].includes(node.type)) || (transfer.entityKind!=='badge' && ['card','island'].includes(node.type))))result.push({value:'item:'+node.id,label:'Колонка '+(column+1)+' · '+next.join(' / ')});if(node.type==='group')visit(node.children || [],column,next);}}
    slide.document.columns.forEach((column,index)=>visit(column,index,[]));if(transfer.kind==='entity')slide.document.columns.forEach((_,i)=>result.push({value:'new:'+i,label:'Новый остров в колонке '+(i+1)}));return result;
  }
  function transferBetweenSlides(transfer,destination){
    const slide=deck.slides.find(value=>value.id===transfer.slideId),option=slideTransferOptions(transfer).find(value=>value.value===destination);if(!slide || !option)return false;
    const source=transfer.kind==='element'?find(transfer.id):find(transfer.ownerId);if(!source)return false;const sourceDoc=doc,targetDoc=slide.document;
    function walk(list,callback){for(const node of list){callback(node);if(node.type==='group')walk(node.children || [],callback);}}
    function linkMap(documentValue){const links=new Map();documentValue.columns.forEach(column=>walk(column,node=>{for(const link of node.links || [])links.set(link.id,link);}));return links;}
    const originalLinks=linkMap(sourceDoc);let target=null;
    if(destination.startsWith('item:')){const id=destination.slice(5);targetDoc.columns.forEach(column=>walk(column,node=>{if(node.id===id)target=node;}));if(!target)return false;}
    let selectedId='',entityId=null,entityKind=null;
    if(transfer.kind==='element'){
      const index=destination.startsWith('column:')?Number(destination.slice(7)):-1;if(index>=targetDoc.columns.length || (index<0 && target?.type!=='group'))return false;
      source.list.splice(source.index,1);if(index>=0){if(source.item.type==='island')source.item.type='card';targetDoc.columns[index].push(source.item);}else{if(source.item.type==='card')source.item.type='island';(target.children ||= []).push(source.item);}selectedId=source.item.id;
    }else{
      const kind=transfer.entityKind,field=kind==='badge'?'badges':kind;if(!['links','tasks','badge'].includes(kind))return false;const values=source.item[field],index=values?.findIndex(value=>value.id===transfer.id) ?? -1;if(index<0)return false;
      if(destination.startsWith('new:')){const column=Number(destination.slice(4));if(!targetDoc.columns[column])return false;target=createItem('card');target.title='';targetDoc.columns[column].push(target);}if(!target || !['group','card','island'].includes(target.type) || (kind!=='badge' && !['card','island'].includes(target.type)))return false;
      const [entity]=values.splice(index,1);(target[field] ||= []).push(entity);selectedId=target.id;entityId=entity.id;entityKind=kind;
    }
    // Links are resolved per slide. If the other end stayed behind, retain the
    // exact URL in the task so a cross-slide move does not break navigation.
    for(const value of [sourceDoc,targetDoc]){const local=linkMap(value);value.columns.forEach(column=>walk(column,node=>{for(const task of node.tasks || [])if(task.linkId && !local.has(task.linkId) && originalLinks.has(task.linkId)){task.url=originalLinks.get(task.linkId).url || '';task.linkId='';}}));}
    deck.activeId=slide.id;doc=targetDoc;selected=selectedId;selectedEntityId=entityId;selectedEntityKind=entityKind;activeTableRow=null;if(entityKind==='badge')activeBadgeId=entityId;else if(entityId)activeEntityId=entityId;inspectorTab=entityId?'content':inspectorTab;save();render();return true;
  }
  function canvasHit(canvas,event){const box=canvas.getBoundingClientRect(),x=(event.clientX-box.left)*WIDTH/box.width,y=(event.clientY-box.top)*HEIGHT/box.height;return {x,y,hit:[...hits].reverse().find(item=>x>=item.x && x<=item.x+item.w && y>=item.y && y<=item.y+item.h && find(item.id))};}
  function onDragStart(event){
    if(shared && (!sharedClient?.selected || sharedError || event.target.closest?.('[data-se-slide]'))){event.preventDefault();return;}
    if(preview || pendingConfirm || slideManagerOpen || addModalOpen || layoutModalOpen)return;
    const slide=event.target.closest?.('[data-se-slide]'),entity=event.target.closest?.('[data-se-drag-entity]'),layer=event.target.closest?.('.se-layer[data-se-select]'),canvas=event.target.closest?.('canvas[data-se-canvas]');
    if(entity && find(selected))dragState={kind:'entity',ownerId:selected,id:entity.dataset.seDragEntity,entityKind:entity.dataset.seDragKind};
    else if(slide)dragState={kind:'slide',id:slide.dataset.seSlide};
    else if(layer && find(layer.dataset.seSelect))dragState={kind:'element',id:layer.dataset.seSelect};
    else if(canvas){const target=canvasHit(canvas,event).hit;if(target && target.entityId && ['links','tasks','badge'].includes(target.entityKind))dragState={kind:'entity',ownerId:target.id,id:target.entityId,entityKind:target.entityKind,sourceRect:target.selection || target};else if(target && !target.entityId)dragState={kind:'element',id:target.id};}
    if(!dragState){event.preventDefault();return;}event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',dragState.kind+':'+dragState.id);
  }
  function onDragOver(event){if(!dragState)return;const selector=dragState.kind==='slide'?'[data-se-slide]':dragState.kind==='entity'?'[data-se-drag-entity],.se-layer[data-se-select],canvas[data-se-canvas],[data-se-slide]':'.se-layer[data-se-select],[data-se-drop-column],canvas[data-se-canvas],[data-se-slide]',target=event.target.closest?.(selector);if(!target)return;if(dragState.kind==='entity' && target.dataset.seDragEntity && target.dataset.seDragKind!==dragState.entityKind)return;event.preventDefault();event.dataTransfer.dropEffect='move';container.querySelectorAll('.se-drag-target').forEach(node=>{if(node!==target)node.classList.remove('se-drag-target','se-drop-before','se-drop-after','se-drop-inside');});target.classList.add('se-drag-target');target.classList.remove('se-drop-before','se-drop-after','se-drop-inside');if(target.matches('[data-se-drag-entity]')){const rect=target.getBoundingClientRect();target.classList.add(event.clientY<rect.top+rect.height/2?'se-drop-before':'se-drop-after');}else if(target.matches('.se-layer[data-se-select]')){const rect=target.getBoundingClientRect(),fraction=(event.clientY-rect.top)/rect.height,item=find(target.dataset.seSelect)?.item;target.classList.add(dragState.kind==='entity'?'se-drop-inside':item?.type==='group' && fraction>.25 && fraction<.75?'se-drop-inside':fraction<.5?'se-drop-before':'se-drop-after');}else if(target.matches('[data-se-slide]')){if(dragState.kind==='slide'){const rect=target.getBoundingClientRect();target.classList.add(event.clientX<rect.left+rect.width/2?'se-drop-before':'se-drop-after');}else target.classList.add('se-drop-inside');}}
  function onDragEnd(){dragState=null;container?.querySelectorAll('.se-drag-target').forEach(node=>node.classList.remove('se-drag-target','se-drop-before','se-drop-after','se-drop-inside'));}
  function onDrop(event){
    if(!dragState)return;const state=dragState;onDragEnd();
    if(state.kind==='slide'){const target=event.target.closest?.('[data-se-slide]');if(!target)return;event.preventDefault();const from=deck.slides.findIndex(s=>s.id===state.id),to=deck.slides.findIndex(s=>s.id===target.dataset.seSlide);if(from<0 || to<0 || from===to)return;let index=to+(event.clientX>target.getBoundingClientRect().left+target.getBoundingClientRect().width/2?1:0);if(from<index)index--;if(index===from)return;const [slide]=deck.slides.splice(from,1);deck.slides.splice(index,0,slide);save();render();return;}
    const slideTarget=event.target.closest?.('[data-se-slide]');if(shared && slideTarget){event.preventDefault();setMessage('Перенос элементов между общими слайдами пока недоступен.','error');return;}if(slideTarget && state.kind!=='slide'){event.preventDefault();const transfer={...state,slideId:slideTarget.dataset.seSlide},options=slideTransferOptions(transfer);if(!options.length){setMessage('Выберите другой содержательный слайд для переноса.','error');return;}pendingConfirm={kind:'slide-transfer',transfer,text:'Выберите место на другом слайде.'};render();container.querySelector('[data-se-transfer-target]')?.focus();return;}
    if(state.kind==='entity'){
      const handle=event.target.closest?.('[data-se-drag-entity]'),canvas=event.target.closest?.('canvas[data-se-canvas]'),layer=event.target.closest?.('.se-layer[data-se-select]');let targetOwner='',targetId='',after=false;
      if(handle){if(handle.dataset.seDragKind!==state.entityKind)return;targetOwner=selected;targetId=handle.dataset.seDragEntity;const rect=handle.getBoundingClientRect();after=event.clientY>=rect.top+rect.height/2;}
      else if(canvas){const point=canvasHit(canvas,event),hit=point.hit;if(!hit)return;targetOwner=hit.id;if(hit.entityId && hit.entityKind===state.entityKind){targetId=hit.entityId;const box=hit.selection || hit,source=state.sourceRect,sameRow=source && source.y<box.y+box.h && box.y<source.y+source.h && (source.x+source.w<=box.x+1 || box.x+box.w<=source.x+1);after=sameRow?point.x>=box.x+box.w/2:point.y>=box.y+box.h/2;}}
      else if(layer)targetOwner=layer.dataset.seSelect;else return;
      event.preventDefault();if(!dropEntity(state.ownerId,state.id,state.entityKind,targetOwner,targetId,after))return;return;
    }
    const layer=event.target.closest?.('.se-layer[data-se-select]'),canvas=event.target.closest?.('canvas[data-se-canvas]'),column=event.target.closest?.('[data-se-drop-column]');
    if(layer){event.preventDefault();const target=find(layer.dataset.seSelect);if(!target)return;const rect=layer.getBoundingClientRect(),fraction=(event.clientY-rect.top)/rect.height;dropElement(state.id,target.item.id,null,fraction>=.5,target.item.type==='group' && fraction>.25 && fraction<.75);return;}
    if(canvas){event.preventDefault();const point=canvasHit(canvas,event),target=point.hit && find(point.hit.id);if(target){const fraction=(point.y-point.hit.y)/Math.max(1,point.hit.h);dropElement(state.id,target.item.id,null,fraction>=.5,target.item.type==='group' && fraction>.25 && fraction<.75);}else{const ratio=doc.layout==='2'?({half:[1,1],third:[1,2],quarter:[1,3]})[effectiveColumnRatio(doc)]:layouts[doc.layout],total=ratio.reduce((a,b)=>a+b,0),available=WIDTH-MARGIN*2-GAP*(ratio.length-1);let x=MARGIN,index=ratio.length-1;for(let i=0;i<ratio.length;i++){const w=available*ratio[i]/total;if(point.x<x+w+GAP/2){index=i;break;}x+=w+GAP;}dropElement(state.id,null,index);}return;}
    if(column){event.preventDefault();dropElement(state.id,null,Number(column.dataset.seDropColumn));}
  }
  function containsItem(candidate) {
    function has(list){return list.some(item=>item===candidate || (item.type==='group' && has(item.children || [])));}
    return deck.slides.some(slide=>slide.document.columns.some(has));
  }
  function roundRect(ctx,x,y,w,h,r,fill) {
    if (w <= 0 || h <= 0) return;
    r=Math.max(0,Math.min(r,w/2,h/2)); ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath(); ctx.fillStyle=fill; ctx.fill();
  }
  // Binding is applied only during layout; saved text and JSON stay unchanged.
  function bindShortWords(value) {
    return String(value ?? '').replace(/(?<![\p{L}\p{N}_])(?:в|во|к|ко|с|со|у|о|об|обо|на|по|из|за|до|от|над|под|при|без|для|про|и|а|но|или|да|же|ли|бы|не)([ \t]+)(?=\S)/giu,match=>match.replace(/[ \t]+$/u,space=>'\u00a0'.repeat(space.length)));
  }
  function relaxBoundGroups(ctx,value,width) {
    return bindShortWords(value).replace(/[^\s\u00a0]+(?:\u00a0+[^\s\u00a0]+)+/gu,group=>{
      if(ctx.measureText(group).width<=width)return group;
      const words=group.split(/\u00a0+/u),chunks=[];let current='';
      for(let i=words.length-1;i>=0;i--){const candidate=current?words[i]+'\u00a0'+current:words[i];if(current && ctx.measureText(candidate).width>width){chunks.unshift(current);current=words[i];}else current=candidate;}
      if(current)chunks.unshift(current);return chunks.join(' ');
    });
  }
  function splitLines(ctx,input,maxWidth) {
    maxWidth=Math.max(1,maxWidth);
    const paragraphs=String(input || '').replace(/\r/g,'').split('\n'), result=[];
    for (const paragraph of paragraphs) {
      if (!paragraph) { result.push(''); continue; }
      let line='';
      for (const word of relaxBoundGroups(ctx,paragraph,maxWidth).split(/[^\S\u00a0]+/u)) {
        if (!word) continue;
        const combined=line ? line+' '+word : word;
        if (ctx.measureText(combined).width <= maxWidth) { line=combined; continue; }
        if (line) { result.push(line); line=''; }
        let chunk='';
        for (const ch of word) {
          if (chunk && ctx.measureText(chunk+ch).width > maxWidth) { result.push(chunk); chunk=ch; } else chunk+=ch;
        }
        line=chunk;
      }
      result.push(line);
    }
    return result;
  }
  function badgeInk(color) {
    const s=validColor(color,'#2559F6');
    const channel=part=>{const n=parseInt(part,16)/255;return n<=0.04045?n/12.92:Math.pow((n+0.055)/1.055,2.4);};
    const luminance=.2126*channel(s.slice(1,3))+.7152*channel(s.slice(3,5))+.0722*channel(s.slice(5,7));
    return (luminance+.05)/.05 >= 1.05/(luminance+.05) ? '#000000' : '#ffffff';
  }
  function loadedImage(url) {
    if (!url) return null;
    if (!images.has(url)) {
      const img=new Image(), entry={img,ready:false,failed:false,promise:null}; images.set(url,entry);
      entry.promise=new Promise(resolve=>{
        img.onload=()=>{entry.ready=true;redraw();resolve(true);};
        img.onerror=()=>{entry.failed=true;redraw();resolve(false);};
      });img.src=url;
    }
    return images.get(url);
  }
  function safeIssueIcon(url) {
    if(!url)return '';
    try {const parsed=new URL(url,window.location.origin);return parsed.origin===window.location.origin && /^https?:$/.test(parsed.protocol)?parsed.href:'';} catch(error){return '';}
  }
  function issueTypeIcon(key) {
    if(!key)return '';
    if(!issueTypeRequests.has(key)){
      const entry={url:''};issueTypeRequests.set(key,entry);
      entry.promise=fetch('/rest/api/2/issue/'+encodeURIComponent(key)+'?fields=issuetype',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}}).then(response=>response.ok?response.json():null).then(data=>{entry.url=safeIssueIcon(data?.fields?.issuetype?.iconUrl || '');if(container)redraw();}).catch(()=>{});
    }
    return issueTypeRequests.get(key).url;
  }
  /* Self-contained FCRM slide geometry. Place this function inside createSlideEditor. */
  function createBadgeLayout() {
    'use strict';
    const FONT = '"FCRM Slide Display", Arial, sans-serif';
    const GAP_TEXT = 5, GAP_BADGES = 6, GAP_COLUMNS = 8, MIN_TEXT = 85;
    const W = [300,400,700];
    const graphemeSegmenter=globalThis.Intl?.Segmenter ? new Intl.Segmenter('ru',{granularity:'grapheme'}) : null;
    const font = (value,size,fallback=400) => (W.includes(Number(value)) ? Number(value) : fallback) + ' ' + size + 'px ' + FONT;
    const hex = (value,fallback) => /^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback;
    const label = (v) => String(v ?? '');
    function contrastInk(value) {
      const c=hex(value,'#2559F6');
      const channel=i=>{const x=parseInt(c.slice(i,i+2),16)/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;};
      const l=.2126*channel(1)+.7152*channel(3)+.0722*channel(5);
      return (l+.05)/.05 >= 1.05/(l+.05) ? '#000000':'#ffffff';
    }
    function issue(out,code,message,entityId='') {
      if (!out.some(v=>v.code===code && v.entityId===entityId && v.message===message)) out.push({code,message,entityId});
    }
    function boundsCenter(ctx,text,fontSize) {
      const m=ctx.measureText(text || 'Ag');
      const asc=m.actualBoundingBoxAscent,desc=m.actualBoundingBoxDescent;
      // Canvas may omit actualBoundingBox*; use the known numeric size, not
      // parseFloat(ctx.font), which may read the font weight or "bold".
      return Number.isFinite(asc)&&Number.isFinite(desc) ? (desc-asc)/2 : fontSize*.5;
    }
    function lines(ctx,input,width) {
      const out=[],max=Math.max(1,width);
      for (const paragraph of label(input).replace(/\r/g,'').split('\n')) {
        if(!paragraph){out.push('');continue;}
        const start=out.length;
        let line='';
        for(const token of relaxBoundGroups(ctx,paragraph,max).match(/[^\s\u00a0]+(?:\u00a0[^\s\u00a0]+)*|[^\S\u00a0]+/gu)||[]) {
          if(/^[^\S\u00a0]+$/u.test(token) && !line) continue;
          if(ctx.measureText(line+token).width<=max){line+=token;continue;}
          if(line){out.push(line.trimEnd());line='';}
          if(/^[^\S\u00a0]+$/u.test(token))continue;
          let chunk='';
          for(const ch of token){if(chunk && ctx.measureText(chunk+ch).width>max){out.push(chunk);chunk=ch;}else chunk+=ch;}
          line=chunk;
        }
        if(line || out.length===start)out.push(line.trimEnd());
      }
      return out;
    }
    function flowingBody(ctx,input,available,bodyY,lineHeight,badges,problems) {
      const result=[];
      let nextY=bodyY;
      const graphemes=text=>{
        if(graphemeSegmenter)return Array.from(graphemeSegmenter.segment(text),part=>part.segment);
        // Keep combining marks, emoji modifiers, joiners and flag pairs with
        // their base even on older browsers without Intl.Segmenter.
        const parts=[];let regionalRun=0;
        for(const ch of text) {
          const n=ch.codePointAt(0),regional=n>=0x1f1e6&&n<=0x1f1ff;
          const attach=/\p{M}/u.test(ch)||(n>=0x1f3fb&&n<=0x1f3ff)||ch==='\u200d'||parts[parts.length-1]?.endsWith('\u200d')||(regional && regionalRun%2===1);
          if(attach && parts.length)parts[parts.length-1]+=ch;else parts.push(ch);
          regionalRun=regional?regionalRun+1:0;
        }
        return parts;
      };
      const whitespace=part=>part!=='\u00a0' && /^\s+$/u.test(part);
      function fit(parts,start,width) {
        let current='',end=start,lastSpace=-1;
        while(end<parts.length) {
          const next=current+parts[end];
          if(ctx.measureText(next).width>width+.05) {
            // Always consume one complete grapheme so a very narrow column
            // cannot loop forever. The issue blocks an incomplete PDF.
            if(end===start)return {text:parts[end],next:end+1,tooWide:true};
            break;
          }
          current=next;if(whitespace(parts[end]))lastSpace=end;end++;
        }
        if(end<parts.length && lastSpace>start) {
          const text=parts.slice(start,lastSpace).join('').trimEnd();
          if(text)return {text,next:lastSpace+1,tooWide:false};
        }
        if(end<parts.length){const bound=parts.findIndex((part,index)=>index>start && index<end && part==='\u00a0');if(bound>start)return {text:parts.slice(start,bound).join(''),next:bound+1,tooWide:false};}
        return {text:current.trimEnd(),next:end,tooWide:false};
      }
      function availableAt(y,text) {
        const metrics=ctx.measureText(text),asc=metrics.actualBoundingBoxAscent,desc=metrics.actualBoundingBoxDescent;
        const known=Number.isFinite(asc)&&Number.isFinite(desc)&&(asc!==0 || desc!==0);
        const top=known?y-asc:y,bottom=known?y+desc:y+lineHeight;
        let width=available;
        for(const badge of badges) {
          if(top<badge.y+badge.height && bottom>badge.y)width=Math.min(width,badge.x-GAP_COLUMNS);
        }
        return Math.max(1,width);
      }
      for(const paragraph of label(input).replace(/\r/g,'').split('\n')) {
        const parts=graphemes(bindShortWords(paragraph));let index=0,produced=false;
        while(index<parts.length) {
          while(index<parts.length && whitespace(parts[index]))index++;
          if(index>=parts.length)break;
          let y=nextY,width=available,candidate;
          // A glyph can extend a little above a top-baseline. If the row
          // starts just below a badge, move that row below the obstacle so it
          // can actually use the full width without clipping the glyph.
          const full=fit(parts,index,available),fullMetrics=ctx.measureText(full.text);
          if(Number.isFinite(fullMetrics.actualBoundingBoxAscent)) {
            let shift=0;
            for(const badge of badges) {
              const edge=badge.y+badge.height;
              if(y>=edge && y-fullMetrics.actualBoundingBoxAscent<edge)
                shift=Math.max(shift,edge-(y-fullMetrics.actualBoundingBoxAscent)+.01);
            }
            // The first description line must stay beside the title; if it
            // needs a larger shift, keep the line in the narrow column instead.
            if(result.length || shift<=2)y+=shift;
          }
          // Re-evaluate the actual glyph bounds after every narrower wrap. A
          // second badge can intersect the shorter resulting line differently.
          for(let attempt=0;attempt<=badges.length;attempt++) {
            candidate=fit(parts,index,width);
            const nextWidth=availableAt(y,candidate.text);
            if(nextWidth>=width-.05)break;
            width=nextWidth;
          }
          if(candidate.tooWide || ctx.measureText(candidate.text).width>width+.05)
            issue(problems,'body-width','Описание не помещается по ширине');
          result.push({text:candidate.text,y,width});nextY=y+lineHeight;index=candidate.next;produced=true;
        }
        if(!produced){result.push({text:'',y:nextY,width:available});nextY+=lineHeight;}
      }
      return result;
    }
    function measure(ctx,options={}) {
      const title=label(options.title),body=label(options.body),available=Math.max(1,Number(options.available)||1),pad=Math.max(0,Number(options.pad)||0);
      const titleSize=Math.max(1,Number(options.titleSize)||16),bodySize=Math.max(1,Number(options.bodySize)||14);
      const titleLineHeight=titleSize+5,bodyLineHeight=bodySize+5,problems=[];
      const titleFont=font(options.titleWeight,titleSize,700),bodyFont=font(options.bodyWeight,bodySize,400),badgeFontSize=11;
      const entries=Array.isArray(options.badges)?options.badges:[];
      ctx.save();ctx.textBaseline='top';ctx.textAlign='left';
      try {
        const badges=[];
        entries.forEach((b,index)=>{
          if(!b || b.enabled===false)return;
          if(b.linkLayout){badges.push({id:label(b.id||index),data:b,main:'',due:'',width:b.linkLayout.width,height:b.linkLayout.height,position:b.position,index,linkLayout:b.linkLayout});return;}
          const main=label(b.text),due=b.compound?label(b.due):'';
          if(!main && !due)return;
          ctx.font=font(b.textWeight,badgeFontSize,400);const mainWidth=ctx.measureText(main).width;
          ctx.font=font(b.dueWeight,badgeFontSize,400);const dueWidth=ctx.measureText(due).width;
          const minWidth=b.compound?112:83,desired=Math.max(minWidth,Math.ceil(mainWidth+12),Math.ceil(dueWidth+18));
          const width=Math.min(available,Math.min(190,desired));
          if(desired>available+.05)issue(problems,'badge-width','Бейдж «'+(main||due)+'» не помещается по ширине',label(b.id||index));
          if(mainWidth>width-10+.05)issue(problems,'badge-text','Название бейджа «'+(main||due)+'» не помещается',label(b.id||index));
          if(b.compound && dueWidth>width-14+.05)issue(problems,'badge-due','Срок бейджа «'+(main||due)+'» не помещается',label(b.id||index));
          badges.push({id:label(b.id||index),data:b,main,due,width,height:b.compound?38:20,position:b.position==='bottom'?'bottom':'top',index});
        });
        const top=badges.filter(b=>b.position==='top'),bottom=badges.filter(b=>b.position==='bottom');
        function pack(badges,maxWidth) {
          const rows=[];let row=null;
          for(const b of badges) {
            // A wrapped link keeps its readable natural height instead of being
            // squeezed into a short badge. Start its own row if necessary.
            const previousBadge=row?.badges.findLast?.(entry=>!entry.linkLayout);
            const textY=b.linkLayout?.ops.filter(op=>op.kind==='text').map(op=>op.y) || [];
            const multiline=textY.length>1 && Math.max(...textY)-Math.min(...textY)>8;
            const needsOwnRow=!!(previousBadge && b.linkLayout && multiline && b.height>previousBadge.height);
            if(!row || needsOwnRow || (row.badges.length && row.width+GAP_BADGES+b.width>maxWidth+.05)) {
              row={badges:[],width:0,height:0};rows.push(row);
            }
            if(row.badges.length)row.width+=GAP_BADGES;
            row.badges.push(b);row.width+=b.width;row.height=Math.max(row.height,b.height);
            if(row.width>maxWidth+.05)issue(problems,'badge-row-width','Бейдж не помещается в доступной области',b.id);
          }
          // A link in the same row takes the height of its nearest badge.
          // Text-only links keep their unframed appearance and font size.
          for(const row of rows){
            const badges=row.badges.filter(b=>!b.linkLayout);
            if(!badges.length)continue;
            for(const [index,b] of row.badges.entries()){
              if(!b.linkLayout)continue;
              let nearest=null,distance=Infinity;
              for(const [otherIndex,other] of row.badges.entries())if(!other.linkLayout && Math.abs(otherIndex-index)<distance){nearest=other;distance=Math.abs(otherIndex-index);}
              const target=nearest.height,old=b.height,layout=b.linkLayout;
              if(old===target)continue;
              const shift=(target-old)/2;
              const firstRect=layout.ops.findIndex(op=>op.kind==='rect');
              layout.ops=layout.ops.map((op,index)=>{
                const next={...op};
                // The first rectangle is the visible link background (or its
                // label in compact mode). Other rectangles are inner status or
                // text backgrounds; keep them centred and within the row.
                if(op.kind==='rect' && index===firstRect){next.y=0;next.h=target;}
                else if(op.kind==='rect'){next.h=Math.min(op.h,target);next.y=Math.max(0,Math.min(target-next.h,op.y+shift));}
                else next.y+=shift;
                return next;
              });
              layout.height=target;
              layout.rows=layout.rows.map(value=>({...value,y:0,h:target,hit:{...value.hit,y:0,h:target}}));
              layout.links=layout.links.map(value=>({...value,y:0,h:target,hit:{...value.hit,y:0,h:target}}));
              b.height=target;
            }
            row.height=Math.max(...row.badges.map(b=>b.height));
          }
          return rows;
        }
        const contentExists=!!(title || body),maxZone=available-MIN_TEXT-GAP_COLUMNS;
        const inline=!!top.length && contentExists && maxZone>=1 && top.every(b=>b.width<=maxZone+.05);
        const topRows=pack(top,inline?maxZone:available);
        const zoneWidth=topRows.reduce((m,row)=>Math.max(m,row.width),0);
        const textWidth=Math.max(1,inline?available-zoneWidth-GAP_COLUMNS:available);
        ctx.font=titleFont;const fullTitle=title?lines(ctx,title,textWidth):[],titleLines=fullTitle.slice(0,2);
        if(fullTitle.length>2)issue(problems,'title-lines','Заголовок не помещается целиком');
        for(const line of titleLines)if(ctx.measureText(line).width>textWidth+.05)issue(problems,'title-width','Заголовок не помещается по ширине');
        const titleHeight=titleLines.length*titleLineHeight;
        const bodyY=titleHeight+(titleHeight && body ? GAP_TEXT : 0);
        let topY=0;
        if(inline && titleLines.length && top.length && top[0].main) {
          ctx.font=titleFont;const titleCenter=boundsCenter(ctx,titleLines[0],titleSize);
          ctx.font=font(top[0].data.textWeight,badgeFontSize,400);const badgeCenter=boundsCenter(ctx,top[0].main,badgeFontSize);
          const textOffset=top[0].data.compound?3:4;
          // Negative coordinates still fit within the owner's upper padding and do not move text.
          topY=Math.max(-pad,titleCenter-badgeCenter-textOffset);
        }
        function positionTop(startY) {
          const positions=[];let nextY=startY;
          for(const row of topRows) {
            let px=available-row.width;
            for(const b of row.badges){positions.push({...b,x:px,y:nextY+(row.height-b.height)/2});px+=b.width+GAP_BADGES;}
            nextY+=row.height+GAP_BADGES;
          }
          return {positions,bottom:topRows.length?nextY-GAP_BADGES:0};
        }
        // Inline badges have a fixed position derived from the first title
        // line. When they cannot fit next to text they flow below all text.
        let topLayout=positionTop(topY);
        ctx.font=bodyFont;
        const bodyRows=body?flowingBody(ctx,body,available,bodyY,bodyLineHeight,inline?topLayout.positions:[],problems):[];
        const bodyLines=bodyRows.map(row=>row.text);
        const textHeight=bodyRows.length?bodyRows[bodyRows.length-1].y+bodyLineHeight:titleHeight;
        if(!inline){topY=textHeight+(textHeight && topRows.length ? GAP_TEXT:0);topLayout=positionTop(topY);}
        const positions=topLayout.positions,topBottom=topLayout.bottom;
        const height=Math.max(0,textHeight,topBottom);
        const bottomRows=pack(bottom,available);let bottomHeight=0;
        for(const row of bottomRows)bottomHeight+=row.height;
        bottomHeight+=Math.max(0,bottomRows.length-1)*GAP_BADGES;
        const bottomPositions=[];let by=0;
        for(const row of bottomRows){let px=available-row.width;for(const b of row.badges){bottomPositions.push({...b,x:px,y:by+(row.height-b.height)/2});px+=b.width+GAP_BADGES;}by+=row.height+GAP_BADGES;}
        return {height,bottomHeight,issues:problems,available,pad,titleFont,bodyFont,titleSize,bodySize,titleLineHeight,bodyLineHeight,
          titleLines,bodyLines,bodyRows,titleY:0,bodyY:bodyRows.length?bodyRows[0].y:bodyY,textHeight,textWidth,titleColor:hex(options.titleColor,'#ffffff'),bodyColor:hex(options.bodyColor,'#ffffff'),top:positions,bottom:bottomPositions,inline};
      } finally {ctx.restore();}
    }
    function roundRect(ctx,x,y,w,h,r,fill) {
      r=Math.max(0,Math.min(r,w/2,h/2));ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();ctx.fillStyle=fill;ctx.fill();
    }
    function draw(ctx,layout,x,y,ownerWidth,ownerHeight) {
      if(!layout)return;
      const ox=x+layout.pad,oy=y+layout.pad,owner={x,y,w:ownerWidth,h:ownerHeight};
      ctx.save();ctx.textBaseline='top';ctx.textAlign='left';
      try {
        ctx.beginPath();ctx.rect(owner.x,owner.y,owner.w,owner.h);ctx.clip();
        ctx.save();ctx.beginPath();ctx.rect(ox,oy+layout.titleY-2,layout.textWidth,layout.titleLines.length*layout.titleLineHeight+4);ctx.clip();
        ctx.font=layout.titleFont;ctx.fillStyle=layout.titleColor;
        layout.titleLines.forEach((line,i)=>ctx.fillText(line,ox,oy+layout.titleY+i*layout.titleLineHeight));ctx.restore();
        ctx.font=layout.bodyFont;ctx.fillStyle=layout.bodyColor;
        layout.bodyRows.forEach(row=>{
          const m=ctx.measureText(row.text),asc=m.actualBoundingBoxAscent,desc=m.actualBoundingBoxDescent;
          const above=Number.isFinite(asc)?Math.max(2,asc+1):2,below=Number.isFinite(desc)?Math.max(layout.bodyLineHeight+2,desc+1):layout.bodyLineHeight+2;
          ctx.save();ctx.beginPath();ctx.rect(ox,oy+row.y-above,row.width,above+below);ctx.clip();
          ctx.fillText(row.text,ox,oy+row.y);ctx.restore();
        });
        function drawBadge(b,bx,by) {
          const fill=hex(b.data.color,'#2559F6');roundRect(ctx,bx,by,b.width,b.height,b.data.compound?7:5,fill);
          ctx.save();ctx.textAlign='center';ctx.textBaseline='top';ctx.beginPath();ctx.rect(bx+5,by+2,Math.max(0,b.width-10),b.data.compound?15:16);ctx.clip();
          ctx.font=font(b.data.textWeight,11);ctx.fillStyle=contrastInk(fill);ctx.fillText(b.main,bx+b.width/2,by+(b.data.compound?9:10)-boundsCenter(ctx,b.main,11));ctx.restore();
          if(b.data.compound){
            roundRect(ctx,bx+5,by+19,Math.max(0,b.width-10),15,4,'#0c0e10');
            ctx.save();ctx.textAlign='center';ctx.textBaseline='top';ctx.beginPath();ctx.rect(bx+7,by+20,Math.max(0,b.width-14),13);ctx.clip();
            ctx.font=font(b.data.dueWeight,11);ctx.fillStyle='#ffffff';ctx.fillText(b.due,bx+b.width/2,by+26.5-boundsCenter(ctx,b.due,11));ctx.restore();
          }
        }
        for(const b of layout.top)if(!b.linkLayout)drawBadge(b,ox+b.x,oy+b.y);
        const bottomY=y+ownerHeight-layout.pad-layout.bottomHeight;
        for(const b of layout.bottom)if(!b.linkLayout)drawBadge(b,ox+b.x,bottomY+b.y);
      } finally {ctx.restore();}
    }
    return {measure,draw};
  }
  const badgeLayout=createBadgeLayout();
  /**
   * Self-contained FCRM slide visuals. Copy createLinkVisuals inside
   * createSlideEditor; no module imports or network operations are required.
   * All geometry is in logical 1280x720 slide pixels. Measurement and drawing
   * share the same operation list. URL rectangles are local to the measured
   * block until drawLinks/drawStatuses translates them.
   */
  function createLinkVisuals() {
    'use strict';
    const FONT = '"FCRM Slide Display", Arial, sans-serif';
    const TEXT_SIZE = 16, LINE_HEIGHT = 21, PAD = 12, GAP = 8;
    const hex = (value, fallback) => /^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback;
    const font = (value, size = TEXT_SIZE, fallback = 400) =>
      ([300,400,700].includes(Number(value)) ? Number(value) : fallback) + ' ' + size + 'px ' + FONT;

    // Return a canonical absolute URL or throw, without making a network request.
    // Explicit // and rejection of backslash are needed because the WHATWG URL
    // parser accepts and silently repairs strings such as https:/example.org.
    function safeUrl(value) {
      if (typeof value !== 'string' || /[\u0000-\u001f\u007f\\]/.test(value)) throw new Error('Некорректный адрес ссылки');
      const raw = value.trim();
      if (!/^https?:\/\//i.test(raw)) throw new Error('Введите полный адрес, начинающийся с http:// или https://');
      // WHATWG's special-URL parser repairs missing authorities, for example
      // `https:///example.com` and `https:////example.com`. Do not silently
      // reinterpret a malformed address as a different host: the authority
      // must contain something before the first path, query or fragment.
      const authority=raw.slice(raw.indexOf('://')+3).split(/[\/?#]/,1)[0];
      if (!authority) throw new Error('Проверьте название узла в адресе ссылки');
      let url;
      try { url = new URL(raw); } catch (error) { throw new Error('Некорректный адрес ссылки'); }
      if (!['http:','https:'].includes(url.protocol) || !url.hostname) throw new Error('Разрешены только полные адреса HTTP и HTTPS');
      // WHATWG implementations do not all reject whitespace in a hostname:
      // some Chromium versions encode it as `%20`. IDNs have already become
      // ASCII punycode here; preserve valid local names, DNS names and IPv6.
      const host=url.hostname;
      const ipv6=/^\[[0-9a-f:.]+\]$/i.test(host);
      const domain=host.endsWith('.') ? host.slice(0,-1) : host;
      const labels=domain.split('.');
      const validDomain=domain.length>0 && domain.length<=253 && labels.every(label =>
        label.length>0 && label.length<=63 && /^[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?$/i.test(label));
      if (!ipv6 && !validDomain) throw new Error('Проверьте название узла в адресе ссылки');
      return url.href;
    }

    function luminance(value) {
      const channels = [1,3,5].map(i => parseInt(value.slice(i,i+2),16)/255)
        .map(n => n <= .04045 ? n/12.92 : ((n+.055)/1.055)**2.4);
      return .2126*channels[0] + .7152*channels[1] + .0722*channels[2];
    }
    function contrast(first, second) {
      const a=luminance(first), b=luminance(second);
      return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    }
    function automaticInk(surface) {
      return contrast(surface,'#ffffff') >= contrast(surface,'#000000') ? '#ffffff' : '#000000';
    }
    function readableAutomaticInk(requested,background) {
      const start=hex(requested,automaticInk(background));
      const end=automaticInk(background),target=Math.min(5.5,contrast(end,background));
      if(contrast(start,background)>=target)return start;
      // Move only the rendered automatic tone towards the higher-contrast end.
      // The small buffer helps preserve legibility when PDF JPEG is rasterized;
      // stored theme values and explicitly chosen status colors stay intact.
      const channels=color=>[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));
      const from=channels(start),to=channels(end);
      const mix=amount=>'#'+from.map((part,index)=>Math.round(part+(to[index]-part)*amount).toString(16).padStart(2,'0')).join('');
      let low=0,high=1;
      for(let i=0;i<12;i++){const mid=(low+high)/2;if(contrast(mix(mid),background)>=target)high=mid;else low=mid;}
      const result=mix(high);return contrast(result,background)>=target?result:end;
    }
    function neutralSurface(background) {
      // Both choices are achromatic. Pick the more distinguishable one for
      // the actual parent background; do not recolour user data or status.
      const dark='#202226',light='#e5e5e5';
      return contrast(background,dark)>=contrast(background,light)?dark:light;
    }
    function addIssue(issues, code, message, entityId, severity = 'error') {
      const id = String(entityId ?? '');
      if (!issues.some(item => item.code === code && item.entityId === id && item.message === message)) {
        issues.push({code, message, entityId:id, severity});
      }
    }
    function styleOptions(opts, issues) {
      const p = opts?.palette || {};
      const surface = hex(p.surface, '#101216');
      const text = hex(p.text, automaticInk(surface));
      const muted = hex(p.muted, text);
      const border = hex(p.border, '#32383f');
      const accent = hex(p.accent, '#6a9cfc');
      if (contrast(surface,text) < 4.5) addIssue(issues,'text-contrast','Цвет текста слабо различим на фоне элемента','', 'warning');
      if (contrast(surface,muted) < 4.5) addIssue(issues,'muted-contrast','Второстепенный текст слабо различим на фоне элемента','', 'warning');
      return {surface,text,muted,border,accent};
    }
    function addRect(ops,x,y,w,h,fill,r=0,stroke='') { ops.push({kind:'rect',x,y,w,h,fill,r,stroke}); }
    function addCircle(ops,x,y,r,fill) { ops.push({kind:'circle',x,y,r,fill}); }
    function addLinkIcon(ops,x,y,size,color) { ops.push({kind:'link-icon',x,y,size,color}); }
    function addText(ops,value,x,y,weight,color,size=TEXT_SIZE,align='left') {
      ops.push({kind:'text',text:String(value),x,y,weight,color,size,align});
    }
    function addUnderline(ops,x,y,w,color){ops.push({kind:'underline',x,y,w,color});}
    function setFont(ctx, weight, size=TEXT_SIZE, fallback=400) { ctx.font=font(weight,size,fallback); }
    function glyphTop(ctx,value,weight,size,centre) {
      const previous=ctx.textBaseline;ctx.textBaseline='top';setFont(ctx,weight,size);
      const metrics=ctx.measureText(value || 'X'),ascent=metrics.actualBoundingBoxAscent,descent=metrics.actualBoundingBoxDescent;
      ctx.textBaseline=previous;
      const offset=Number.isFinite(ascent) && Number.isFinite(descent) && ascent+descent>0?(descent-ascent)/2:size/2;
      return centre-offset;
    }

    /** Word-wrap without changing the saved string. Long tokens split at code
     * point boundaries; a single glyph wider than the column is reported. */
    function wrap(ctx, value, width, weight, issues, entityId, field, size=TEXT_SIZE) {
      const available=Math.max(1,width), lines=[];
      setFont(ctx,weight,size);
      for (const paragraph of String(value ?? '').replace(/\r/g,'').split('\n')) {
        if (!paragraph) { lines.push('');continue; }
        const before=lines.length;
        const tokens=relaxBoundGroups(ctx,paragraph,available).match(/[^\s\u00a0]+(?:\u00a0[^\s\u00a0]+)*|[^\S\u00a0]+/gu) || [];let line='';
        function push(){ lines.push(line.trimEnd()); line=''; }
        for (const token of tokens) {
          const spaces=/^[^\S\u00a0]+$/u.test(token);
          if (spaces && !line) continue;
          if (ctx.measureText(line+token).width <= available) { line+=token;continue; }
          if (line) push();
          if (spaces) continue;
          if (ctx.measureText(token).width <= available) { line=token;continue; }
          let part='';
          for (const char of token) {
            if (ctx.measureText(char).width > available) {
              addIssue(issues,'text-width','Не хватает ширины для текста «'+field+'»',entityId);
            }
            if (part && ctx.measureText(part+char).width > available) { line=part;push();part=char; }
            else part+=char;
          }
          line=part;
        }
        if (line || lines.length===before) push();
      }
      return lines.length ? lines : [''];
    }
    function prepareWidth(width, issues, minWidth=100) {
      const valid=Number.isFinite(Number(width)) && Number(width)>0;
      if (!valid) addIssue(issues,'width','Не удалось определить ширину элемента','');
      const result=valid ? Number(width) : 1;
      if (result < minWidth) addIssue(issues,'width','Ссылкам и статусам нужно больше места по ширине','');
      return result;
    }
    function startLayout(kind,width,issues,opts) {
      const result={kind,width,height:0,issues,ops:[],links:[],rows:[]};
      result.palette=styleOptions(opts,issues);
      return result;
    }
    function emptyLayout(kind,width,opts) {
      const numeric=Number(width),w=Number.isFinite(numeric) && numeric>0?numeric:1;
      const result=startLayout(kind,w,[],opts);
      // An absent component cannot overflow or have an unreadable color.
      result.issues.length=0;
      if(kind==='statuses'){
        const maxColumns=Math.max(1,Math.min(3,Number(opts.maxColumns)||3));
        result.columns=Math.max(1,Math.min(maxColumns,Math.floor((w+GAP)/(170+GAP))));
      }
      return result;
    }
    function validateId(id, index, seen, issues, kind) {
      const value=typeof id==='string' && id ? id : kind+'-'+index;
      if (!id || typeof id!=='string') addIssue(issues,'missing-id','У элемента нет идентификатора',value);
      if (seen.has(value)) addIssue(issues,'duplicate-id','Идентификаторы элементов повторяются',value);
      seen.add(value);return value;
    }
    function checkedUrl(value, issues, entityId, required) {
      const raw=typeof value==='string' ? value : '';
      if (!raw.trim() && !required) return null;
      try { return safeUrl(raw); }
      catch(error) { addIssue(issues,'url',error.message || 'Проверьте адрес ссылки',entityId);return null; }
    }
    function capHeight(result,opts) {
      if (opts && opts.maxHeight !== undefined) {
        const limit=Number(opts.maxHeight);
        if (!Number.isFinite(limit) || limit<=0) addIssue(result.issues,'height','Не удалось определить доступную высоту','');
        else if(result.height > limit+.01) addIssue(result.issues,'overflow','Элементы не помещаются: выберите более широкую колонку или перенесите часть на другой слайд','');
      }
      return result;
    }

    function textNaturalWidth(ctx,value,weight,size=TEXT_SIZE) {
      setFont(ctx,weight,size);
      return Math.max(0,...String(value ?? '').replace(/\r/g,'').split('\n').map(line=>ctx.measureText(line).width));
    }
    function offsetOps(target,source,x,y) {
      for(const op of source) target.push({...op,x:op.x+x,y:op.y+y});
    }
    function addJiraIcon(ops,x,y,size,color,image) {ops.push(image?{kind:'issue-icon',x,y,size,image}:{kind:'jira-icon',x,y,size,color});}

    // Measure one complete visual link. Components can wrap inside the link,
    // but the resulting link itself is never split between outer rows.
    function measureLinkUnit(ctx,item,id,maxWidth,orientation,palette,issues,opts) {
      const actualType=actualLinkType(item),type=actualType==='jira'?'Jira':actualType==='planner'?'Planner':actualType==='figma'?'Figma':'Ссылка';
      if(type==='Ссылка')addIssue(issues,'link-type','Выберите тип ссылки Jira или Planner',id);
      const title=String(item.label ?? ''),status=String(item.status ?? ''),hasTitle=!!title.trim();
      const shownStatus=item.statusVisible!==false && status.trim()?status:'';
      const href=checkedUrl(item.url,issues,id,true);
      const textOnly=textOnlyLink(item),compact=!textOnly && item.variant==='compact',neutral=item.appearance==='neutral';
      if(textOnly){
        const backdrop=hex(opts.ownerBackground,palette.surface),size=11,lineHeight=20,unitOps=[],parts=[];
        const addPart=(value,weight,ink,underlined)=>{if(!value)return;setFont(ctx,weight,size);const natural=Math.ceil(ctx.measureText(value).width);const lines=wrap(ctx,value,maxWidth,weight,issues,id,'Текст ссылки',size);parts.push({lines,weight,ink,underlined,w:Math.min(maxWidth,natural)});};
        addPart(hasTitle?title:type,item.labelWeight,readableAutomaticInk(neutral?palette.text:palette.accent,backdrop),true);
        const statusInk=(item.statusColorMode || 'neutral')==='neutral'?palette.muted:hex(item.statusColorMode==='explicit'?item.statusColor:item.resolvedStatusColor,palette.accent);
        addPart(shownStatus,item.statusWeight,readableAutomaticInk(statusInk,backdrop),false);
        let x=0,y=0,maxX=0;
        for(const part of parts){if(x && (part.lines.length>1 || x+4+part.w>maxWidth)){y+=lineHeight;x=0;}else if(x)x+=4;
          part.lines.forEach((value,i)=>{const top=glyphTop(ctx,value,part.weight,size,y+i*lineHeight+lineHeight/2);addText(unitOps,value,x,top,part.weight,part.ink,size);if(part.underlined){setFont(ctx,part.weight,size);addUnderline(unitOps,x,y+i*lineHeight+17,Math.min(part.w,ctx.measureText(value).width),part.ink);}});
          maxX=Math.max(maxX,x+part.w);if(part.lines.length>1){y+=(part.lines.length-1)*lineHeight;x=part.w;}else x+=part.w;
        }
        const accessible=type+' · '+(hasTitle?title:(href || String(item.url || '')))+(shownStatus?' · '+shownStatus:'');
        return {id,type,title,href,accessible,compact:false,textOnly:true,w:Math.max(1,maxX),h:y+lineHeight,ops:unitOps};
      }
      const composition=linkCompositionSetting(item);
      if(composition==='merged' || (composition==='auto' && opts.badgeRow)){
        const backdrop=hex(opts.ownerBackground,palette.surface),fill=neutral?neutralSurface(backdrop):'#2559f6',ink=neutral?automaticInk(fill):'#ffffff',size=11,pad=8,lineHeight=14;
        const iconOnly=item.type==='jira' && item.jiraIconOnly===true,caption=iconOnly?[hasTitle?title:'',shownStatus].filter(Boolean).join(' · '):(hasTitle?(item.type==='jira' && item.jiraTitle==='inside'?title:type+' · '+title):type)+(shownStatus?' · '+shownStatus:'');
        const iconWidth=iconOnly?16:0,available=Math.max(1,maxWidth-pad*2-iconWidth);setFont(ctx,item.labelWeight,size);
        const lines=caption?wrap(ctx,caption,available,item.labelWeight,issues,id,'Ссылка',size):[],width=Math.min(maxWidth,Math.max(20,Math.ceil(Math.max(...lines.map(line=>ctx.measureText(line).width),0))+pad*2+iconWidth)),height=Math.max(20,lines.length*lineHeight+6),unitOps=[];
        addRect(unitOps,0,0,width,height,fill,5);if(iconOnly)addJiraIcon(unitOps,pad,(height-12)/2,12,ink,item.issueIconImage);
        lines.forEach((value,i)=>addText(unitOps,value,pad+iconWidth,glyphTop(ctx,value,item.labelWeight,size,(height-lines.length*lineHeight)/2+i*lineHeight+lineHeight/2),item.labelWeight,ink,size));
        return {id,type,title,href,accessible:type+' · '+(hasTitle?title:(href || String(item.url || '')))+(shownStatus?' · '+shownStatus:''),compact:true,textOnly:false,w:width,h:height,ops:unitOps};
      }
      const backdrop=compact || textOnly?hex(opts.ownerBackground,palette.surface):palette.surface;
      const outer=0,innerMax=Math.max(1,maxWidth-outer*2),gap=5,linkSize=11,linkLineHeight=14;
      const inside=!textOnly && item.type==='jira' && item.jiraTitle==='inside' && hasTitle;
      const iconOnly=item.type==='jira' && item.jiraIconOnly===true,typeText=textOnly?'':inside?title:iconOnly?'':type,externalTitle=textOnly?(hasTitle?title:type):(inside || !hasTitle?'':title);
      const typeWeight=inside?item.labelWeight:700,icon=!textOnly && item.type==='jira' && (compact || inside || iconOnly),iconPart=icon?16:0;
      const typePadX=6,typeNatural=typeText?Math.ceil(textNaturalWidth(ctx,typeText,typeWeight,linkSize))+typePadX*2+iconPart:iconOnly?20:0;
      const protectedTitle=compact && !!opts.backgroundImage,titlePad=protectedTitle?5:0;
      const titleNatural=externalTitle?Math.ceil(textNaturalWidth(ctx,externalTitle,item.labelWeight,linkSize))+titlePad*2:0;
      const statusMode=item.statusColorMode || 'neutral',statusPad=textOnly?0:7;
      const statusNatural=shownStatus?Math.ceil(textNaturalWidth(ctx,shownStatus,item.statusWeight,linkSize))+statusPad*2:0;
      const natural=[typeNatural,titleNatural,statusNatural].filter(n=>n>0).reduce((sum,n,index)=>sum+n+(index?gap:0),0)+outer*2;
      const pinStatus=item.statusPlacement==='right' && !!shownStatus && orientation==='vertical';
      const unitWidth=(!compact || pinStatus) && !textOnly && orientation==='vertical'?maxWidth:Math.min(maxWidth,Math.max(1,natural));
      const innerWidth=Math.max(1,unitWidth-outer*2),segments=[];
      if(typeText || iconOnly){
        const typeWidth=Math.min(innerWidth,Math.max(1,typeNatural)),textWidth=typeWidth-typePadX*2-iconPart;
        if(typeText && textWidth<1)addIssue(issues,'width','Не хватает места для типа ссылки',id);
        const lines=typeText?wrap(ctx,typeText,Math.max(1,textWidth),typeWeight,issues,id,'Тип ссылки',linkSize):[];
        segments.push({kind:'type',w:typeWidth,h:Math.max(20,lines.length*linkLineHeight+6),lines,weight:typeWeight,padX:typePadX,icon});
      }
      if(externalTitle){
        const reserved=pinStatus?innerWidth-Math.min(innerWidth,typeNatural)-Math.min(innerWidth,statusNatural)-gap*((typeNatural?1:0)+1):innerWidth;
        const titleWidth=Math.min(reserved>=40?reserved:innerWidth,Math.max(1,titleNatural));
        if(titleWidth-titlePad*2<1)addIssue(issues,'width','Не хватает места для названия ссылки',id);
        const lines=wrap(ctx,externalTitle,Math.max(1,titleWidth-titlePad*2),item.labelWeight,issues,id,'Название ссылки',linkSize);
        segments.push({kind:'title',w:titleWidth,h:Math.max(20,lines.length*linkLineHeight+6),lines,weight:item.labelWeight,padX:titlePad,protectedTitle});
      }
      if(shownStatus){
        const statusWidth=Math.min(innerWidth,Math.max(1,statusNatural)),textWidth=statusWidth-statusPad*2;
        if(textWidth<1)addIssue(issues,'width','Не хватает места для статуса ссылки',id);
        const lines=wrap(ctx,shownStatus,Math.max(1,textWidth),item.statusWeight,issues,id,'Статус ссылки',linkSize);
        segments.push({kind:'status',w:statusWidth,h:textOnly?lines.length*linkLineHeight:Math.max(20,lines.length*linkLineHeight+6),lines,weight:item.statusWeight,padX:statusPad});
      }
      const lines=[];let current=[],lineW=0,lineH=0;
      function flush(){if(current.length){lines.push({items:current,w:lineW,h:lineH});current=[];lineW=0;lineH=0;}}
      for(const segment of segments){
        const required=current.length?gap:0;
        if(current.length && lineW+required+segment.w>innerWidth+.001)flush();
        const offset=current.length?gap:0;
        if(pinStatus && segment.kind==='status'){const rightX=innerWidth-segment.w;if(current.length && lineW+gap>rightX)flush();current.push({...segment,x:rightX});lineW=innerWidth;}else{current.push({...segment,x:lineW+offset});lineW+=offset+segment.w;}lineH=Math.max(lineH,segment.h);
      }
      flush();
      const contentHeight=lines.reduce((sum,line,index)=>sum+line.h+(index?gap:0),0);
      const unitHeight=Math.max(20,contentHeight),unitOps=[];
      if(!compact && !textOnly)addRect(unitOps,0,0,unitWidth,unitHeight,palette.surface,5,palette.border);
      let yy=(unitHeight-contentHeight)/2;
      for(const line of lines){
        for(const segment of line.items){
          // Keep the first line aligned even when another segment wraps.
          const xx=outer+segment.x,sy=yy+(line.h-segment.h)/2,firstCentre=sy+(segment.h-segment.lines.length*linkLineHeight)/2+linkLineHeight/2;
          if(segment.kind==='type'){
            const fill=neutral?neutralSurface(backdrop):'#2559f6',ink=neutral?automaticInk(fill):'#ffffff';
            const standaloneIcon=segment.icon && iconOnly && !!item.issueIconImage;
            if(!standaloneIcon)addRect(unitOps,xx,sy,segment.w,segment.h,fill,5,neutral?ink:'');
            if(segment.icon){const size=standaloneIcon?20:12;addJiraIcon(unitOps,xx+(standaloneIcon?0:iconOnly?4:segment.padX),sy+(segment.h-size)/2,size,ink,item.issueIconImage);}
            segment.lines.forEach((value,i)=>addText(unitOps,value,xx+segment.padX+(segment.icon?16:0),glyphTop(ctx,value,segment.weight,linkSize,firstCentre+i*linkLineHeight),segment.weight,ink,linkSize));
          } else if(segment.kind==='title'){
            const inheritedInk=textOnly && !neutral?palette.accent:palette.text;
            const manualThemeInk=neutral?opts.manualText:opts.manualAccent;
            const ink=textOnly && !manualThemeInk?readableAutomaticInk(inheritedInk,backdrop):inheritedInk;
            if(segment.protectedTitle){const fill=contrast(ink,'#000000')>=contrast(ink,'#ffffff')?'#000000':'#ffffff';addRect(unitOps,xx,sy,segment.w,segment.h,fill,4);}
            else if(contrast(ink,backdrop)<4.5)addIssue(issues,'text-contrast','Цвет названия ссылки слабо различим на фоне острова',id,'warning');
            if(textOnly && opts.backgroundImage)addIssue(issues,'image-contrast','Проверьте читаемость текстовой ссылки на изображении',id,'warning');
            segment.lines.forEach((value,i)=>{
              const top=glyphTop(ctx,value,segment.weight,linkSize,firstCentre+i*linkLineHeight);
              addText(unitOps,value,xx+segment.padX,top,segment.weight,ink,linkSize);
              if(textOnly){setFont(ctx,segment.weight);addUnderline(unitOps,xx,Math.min(sy+(i+1)*LINE_HEIGHT-1,top+18),Math.min(segment.w,ctx.measureText(value).width),ink);}
            });
          } else {
            const requested=statusMode==='explicit'?item.statusColor:item.resolvedStatusColor;
            if(statusMode==='explicit' && !/^#[0-9a-f]{6}$/i.test(requested || ''))addIssue(issues,'status-color','Проверьте цвет статуса ссылки',id);
            if(textOnly){
              const requestedInk=statusMode==='neutral'?palette.muted:hex(requested,palette.accent);
              const manualStatusInk=statusMode==='explicit' || (statusMode==='neutral'?opts.manualText:opts.manualAccent);
              const ink=manualStatusInk?requestedInk:readableAutomaticInk(requestedInk,backdrop);
              if(contrast(ink,backdrop)<4.5)addIssue(issues,'status-contrast','Цвет статуса слабо различим на фоне ссылки',id,'warning');
              segment.lines.forEach((value,i)=>addText(unitOps,value,xx,glyphTop(ctx,value,segment.weight,linkSize,firstCentre+i*linkLineHeight),segment.weight,ink,linkSize));
            } else {
              const fill=statusMode==='neutral'?neutralSurface(backdrop):hex(requested,palette.accent),ink=automaticInk(fill);
              if(statusMode!=='neutral' && contrast(fill,backdrop)<3)addIssue(issues,'status-contrast','Цвет статуса слабо различим на фоне ссылки',id,'warning');
              addRect(unitOps,xx,sy,segment.w,segment.h,fill,5,statusMode==='neutral'?ink:'');
              segment.lines.forEach((value,i)=>addText(unitOps,value,xx+segment.padX,glyphTop(ctx,value,segment.weight,linkSize,firstCentre+i*linkLineHeight),segment.weight,ink,linkSize));
            }
          }
        }
        yy+=line.h+gap;
      }
      const accessible=type+' · '+(hasTitle?title:(href || String(item.url || '')))+(shownStatus?' · '+shownStatus:'');
      return {id,type,title,href,accessible,compact,textOnly,w:unitWidth,h:unitHeight,ops:unitOps};
    }

    /** links: [{id,type,label,url,labelWeight,variant,appearance,jiraTitle,
     * status,statusWeight,statusVisible,statusColorMode,statusColor}].
     * opts.layout is 'vertical' (default) or 'horizontal'. PDF uses visual
     * x/y/w/h; row.hit/link.hit are independently clipped interaction boxes. */
    function measureLinks(ctx, links, width, opts={}) {
      if(Array.isArray(links) && links.length===0)return emptyLayout('links',width,opts);
      const issues=[], w=prepareWidth(width,issues,54), result=startLayout('links',w,issues,opts);
      if(!Array.isArray(links)){addIssue(issues,'links-invalid','Список ссылок не распознан','');return result;}
      const ids=new Set(),orientation=opts.layout==='horizontal'?'horizontal':'vertical',units=[];
      ctx.save();
      try {
        links.forEach((value,index)=>{
          const item=value && typeof value==='object'?value:{},id=validateId(item.id,index,ids,issues,'link');
          units.push(measureLinkUnit(ctx,item,id,opts.grouped?Math.max(1,w-20):w,opts.grouped && orientation==='horizontal'?'horizontal':orientation,result.palette,issues,opts));
        });
        if(opts.grouped && units.length){
          const inset=10,gap=12,rows=[];let current=[],used=0;
          for(const [index,unit] of units.entries()){
            const required=current.length?gap:0;
            if(current.length && (orientation==='vertical' || used+required+unit.w>w-inset*2+.01)){rows.push(current);current=[];used=0;}
            if(current.length)used+=gap;
            current.push({unit,index,x:inset+used});used+=unit.w;
          }
          if(current.length)rows.push(current);
          let y=0;
          for(const [rowIndex,row] of rows.entries()){
            const rowH=Math.max(28,...row.map(cell=>cell.unit.h+8));
            for(const [cellIndex,cell] of row.entries()){
              const {unit,index,x}=cell,visualY=y+(rowH-unit.h)/2;
              const bodyOps=unit.ops.filter((op,i)=>!(i===0 && op.kind==='rect' && !unit.compact && !unit.textOnly));
              offsetOps(result.ops,bodyOps,x,visualY);
              const left=orientation==='vertical'?0:Math.max(0,x-gap/2),right=orientation==='vertical'?w:Math.min(w,x+unit.w+gap/2);
              const hit={x:left,y,w:right-left,h:rowH};
              result.rows.push({entityId:unit.id,x,y:visualY,w:unit.w,h:unit.h,type:unit.type,label:unit.title,hit});
              if(unit.href)result.links.push({...hit,hit,url:unit.href,label:unit.accessible+' · ссылка '+(index+1)+' из '+units.length,entityId:unit.id});
              if(cellIndex<row.length-1)addRect(result.ops,x+unit.w+gap/2,y+5,1,Math.max(1,rowH-10),result.palette.border);
            }
            y+=rowH;if(rowIndex<rows.length-1)addRect(result.ops,inset,y-1,Math.max(1,w-inset*2),1,result.palette.border);
          }
          result.ops.unshift({kind:'rect',x:0,y:0,w,h:y,fill:result.palette.surface,r:8});result.height=y;
          return capHeight(result,opts);
        }
        // Visual rows and their exact hit areas share one layout. Large keyboard
        // targets are provided separately by the preview's link list.
        const rowGap=5,edge=0;let y=edge,current=[],lineWidth=0,lineHeight=0;
        function flush(){
          if(!current.length)return;
          for(const cell of current){
            const visualY=y+(lineHeight-cell.unit.h)/2,hit={x:cell.x,y,w:cell.slotWidth,h:lineHeight};
            offsetOps(result.ops,cell.unit.ops,cell.x,visualY);
            const row={entityId:cell.unit.id,x:cell.x,y:visualY,w:cell.unit.w,h:cell.unit.h,type:cell.unit.type,label:cell.unit.title,hit};
            result.rows.push(row);
            if(cell.unit.href)result.links.push({x:row.x,y:row.y,w:row.w,h:row.h,hit,url:cell.unit.href,label:cell.unit.accessible+' · ссылка '+(cell.unit.index+1)+' из '+units.length,entityId:cell.unit.id});
          }
          y+=lineHeight;current=[];lineWidth=0;lineHeight=0;
        }
        units.forEach((unit,index)=>{
          unit.index=index;
          const slotWidth=unit.w,slotHeight=unit.h;
          if(orientation==='vertical' && current.length){
            flush();y+=rowGap;
          }
          let gap=current.length?rowGap:0;
          if(orientation==='horizontal' && current.length && lineWidth+gap+slotWidth>w+.001){flush();y+=rowGap;gap=0;}
          current.push({unit,x:lineWidth+gap,slotWidth});lineWidth+=gap+slotWidth;lineHeight=Math.max(lineHeight,slotHeight);
        });
        flush();result.height=y+edge;
      } finally {ctx.restore();}
      return capHeight(result,opts);
    }

    /** tasks: [{id,label,status,url?,linkId?,labelWeight,statusWeight,color?}].
     * Resolve a task's linkId to its target URL before calling this function. */
    function measureStatuses(ctx, tasks, width, opts={}) {
      if(Array.isArray(tasks) && tasks.length===0)return emptyLayout('statuses',width,opts);
      const issues=[], w=prepareWidth(width,issues), result=startLayout('statuses',w,issues,opts);
      if (!Array.isArray(tasks)) { addIssue(issues,'tasks-invalid','Список статусов не распознан','');return result; }
      const ids=new Set(), {ops,palette}=result, minCard=170;
      const maxColumns=Math.max(1,Math.min(3,Number(opts.maxColumns)||3));
      const count=opts.grouped?1:Math.max(1,Math.min(tasks.length,maxColumns,Math.floor((w+GAP)/(minCard+GAP))));
      const cardW=Math.max(1,(w-(count-1)*GAP)/count);let y=0;
      ctx.save();
      try {
        const cards=tasks.map((value,index)=>{
          const item=value && typeof value==='object' ? value : {},id=validateId(item.id,index,ids,issues,'task');
          const title=String(item.label ?? ''),visibleTitle=title || 'Без названия';
          const status=String(item.status ?? ''),statusShown=item.statusVisible!==false,hasStatus=!!status.trim(),visibleStatus=statusShown?(hasStatus?status:'Статус не задан'):'';
          const shape=taskStatusShape(item),badge=statusShown && shape==='badge' && hasStatus,dot=statusShown && shape==='dot';
          const href=checkedUrl(item.url,issues,id,Boolean(item.linkId));
          const available=Math.max(1,cardW-PAD*2),sequence=String(index+1).padStart(2,'0'),showNumber=item.showNumber!==false;
          const horizontal=item.contentLayout==='horizontal',arrowReserve=href?22:0;
          let titleX=PAD,titleY=showNumber&&!horizontal?PAD+LINE_HEIGHT+5:PAD;
          if(horizontal && showNumber){setFont(ctx,700);titleX+=Math.ceil(ctx.measureText(sequence).width)+GAP;}
          const titleAvailable=Math.max(1,cardW-titleX-PAD-(horizontal||!showNumber?arrowReserve:0));
          const titleLines=wrap(ctx,visibleTitle,titleAvailable,item.labelWeight,issues,id,'Название задачи');
          let statusX=PAD,statusY=titleY+titleLines.length*LINE_HEIGHT+8,inline=false;
          const statusInset=badge?16:dot?14:0,statusFont=11,statusLineHeight=14;
          let statusLines=statusShown?wrap(ctx,visibleStatus,Math.max(1,available-statusInset-(horizontal?arrowReserve:0)),item.statusWeight,issues,id,'Статус задачи',statusFont):[];
          if(statusShown && horizontal && titleLines.length===1 && !/[\r\n]/.test(visibleStatus)){
            setFont(ctx,item.labelWeight);const titleWidth=ctx.measureText(titleLines[0]).width;
            setFont(ctx,item.statusWeight,statusFont);const statusWidth=ctx.measureText(visibleStatus).width;
            const inlineX=titleX+titleWidth+GAP;
            if(inlineX+statusInset+statusWidth<=cardW-PAD-arrowReserve){statusX=inlineX;statusY=titleY+(LINE_HEIGHT-20)/2;statusLines=[visibleStatus];inline=true;}
          }
          const statusHeight=statusShown?Math.max(20,statusLines.length*statusLineHeight+6):0;
          const noteY=Math.max(titleY+titleLines.length*LINE_HEIGHT,statusShown?statusY+statusHeight:0)+4,note=String(item.description || '').trim(),noteLines=note?wrap(ctx,note,Math.max(1,cardW-titleX-PAD-arrowReserve),400,issues,id,'Описание задачи',12):[];
          const contentEnd=Math.max(titleY+titleLines.length*LINE_HEIGHT,statusShown?statusY+statusHeight:0,noteLines.length?noteY+noteLines.length*16:0,showNumber?PAD+LINE_HEIGHT:0,href?PAD+16:0);
          const h=Math.max(showNumber?62:46,contentEnd+PAD);
          const marker=hex(item.color,palette.accent);
          if(statusShown && item.color && !/^#[0-9a-f]{6}$/i.test(item.color))addIssue(issues,'status-color','Проверьте цвет статуса',id);
          if((badge || dot) && contrast(marker,palette.surface)<3)addIssue(issues,'status-contrast','Цвет отметки статуса слабо различим на фоне',id,'warning');
          return {id,title,visibleTitle,status,visibleStatus,href,titleLines,statusLines,sequence,showNumber,titleX,titleY,statusX,statusY,statusHeight,statusFont,statusLineHeight,noteLines,noteY,contentEnd,h,marker,item,badge,dot,inline};
        });
        for(let start=0;start<cards.length;start+=count){
          const row=cards.slice(start,start+count),rowHeight=Math.max(...row.map(card=>card.h));
          row.forEach((card,column)=>{
            const x=column*(cardW+GAP),item=card.item;
            if(!opts.grouped)addRect(ops,x,y,cardW,rowHeight,palette.surface,8,palette.border);
            // Center the entire content block within equal-height cards in the same row.
            const contentTop=PAD,shift=(rowHeight-(card.contentEnd-contentTop))/2-contentTop;
            const numberInk=contrast(palette.accent,palette.surface)>=4.5?palette.accent:palette.text;
            const titleCentre=y+shift+card.titleY+LINE_HEIGHT/2;
            if(card.showNumber){
              const centre=card.inline?titleCentre:y+shift+PAD+LINE_HEIGHT/2;
              addText(ops,card.sequence,x+PAD,glyphTop(ctx,card.sequence,700,TEXT_SIZE,centre),700,numberInk);
            }
            if(card.href){
              setFont(ctx,700,TEXT_SIZE);const iconSize=14;
              if(card.showNumber && ctx.measureText(card.sequence).width+iconSize+8>cardW-PAD*2)addIssue(issues,'width','Не хватает места для признака ссылки в карточке',card.id);
              const iconInk=contrast(numberInk,palette.surface)>=4.5?numberInk:automaticInk(palette.surface);
              addLinkIcon(ops,x+cardW-PAD-iconSize,y+shift+PAD+2,iconSize,iconInk);
            }
            card.titleLines.forEach((line,i)=>addText(ops,line,x+card.titleX,glyphTop(ctx,line,item.labelWeight,TEXT_SIZE,titleCentre+i*LINE_HEIGHT),item.labelWeight,palette.text));
            card.noteLines.forEach((line,i)=>addText(ops,line,x+card.titleX,y+shift+card.noteY+i*16,400,palette.muted,12));
            const statusCentre=y+shift+card.statusY+card.statusHeight/2-(card.statusLines.length-1)*card.statusLineHeight/2;
            if(card.badge){
              const measured=Math.max(...card.statusLines.map(line=>{setFont(ctx,item.statusWeight,card.statusFont);return ctx.measureText(line).width;}));
              const badgeWidth=Math.min(cardW-card.statusX-PAD,Math.ceil(measured)+16);
              addRect(ops,x+card.statusX,y+shift+card.statusY,badgeWidth,card.statusHeight,card.marker,5);
              const ink=automaticInk(card.marker);
              card.statusLines.forEach((line,i)=>addText(ops,line,x+card.statusX+8,glyphTop(ctx,line,item.statusWeight,card.statusFont,statusCentre+i*card.statusLineHeight),item.statusWeight,ink,card.statusFont));
            }else{
              if(card.dot)addCircle(ops,x+card.statusX+4,statusCentre,4,card.marker);
              const inset=card.dot?14:0;
              card.statusLines.forEach((line,i)=>addText(ops,line,x+card.statusX+inset,glyphTop(ctx,line,item.statusWeight,card.statusFont,statusCentre+i*card.statusLineHeight),item.statusWeight,palette.text,card.statusFont));
            }
            const box={entityId:card.id,x,y,w:cardW,h:rowHeight,label:card.title,status:card.status};result.rows.push(box);
            if(card.href)result.links.push({x,y,w:cardW,h:rowHeight,url:card.href,label:'Задача · '+card.visibleTitle+(card.visibleStatus?' · '+card.visibleStatus:'')+' · Открыть ссылку',entityId:card.id});
          });
          y+=rowHeight+(opts.grouped?0:GAP);
          if(opts.grouped && start+count<cards.length)addRect(ops,PAD,y-1,Math.max(1,w-PAD*2),1,palette.border);
        }
        if(opts.grouped && cards.length)ops.unshift({kind:'rect',x:0,y:0,w,h:y,fill:palette.surface,r:8});
      } finally {ctx.restore();}
      result.height=cardsLength(tasks)?y-(opts.grouped?0:GAP):0;result.columns=count;return capHeight(result,opts);
    }

    function cardsLength(value){ return Array.isArray(value)?value.length:0; }

    function intersect(a,b) {
      const x=Math.max(a.x,b.x),y=Math.max(a.y,b.y),right=Math.min(a.x+a.w,b.x+b.w),bottom=Math.min(a.y+a.h,b.y+b.h);
      return right>x && bottom>y ? {x,y,w:right-x,h:bottom-y} : null;
    }
    function globalLinks(layout,x,y,clipRect) {
      const own={x,y,w:layout.width,h:layout.height};
      const clip=clipRect ? intersect(own,clipRect) : own;
      if (!clip) return [];
      return layout.links.flatMap(link=>{
        const rect=intersect({x:x+link.x,y:y+link.y,w:link.w,h:link.h},clip);
        const sourceHit=link.hit || link;
        const hit=intersect({x:x+sourceHit.x,y:y+sourceHit.y,w:sourceHit.w,h:sourceHit.h},clip);
        return rect && hit ? [{...link,...rect,hit}] : [];
      });
    }
    function draw(ctx,layout,x,y,clipRect) {
      ctx.save();
      try {
        if(clipRect) {ctx.beginPath();ctx.rect(clipRect.x,clipRect.y,clipRect.w,clipRect.h);ctx.clip();}
        ctx.beginPath();ctx.rect(x,y,layout.width,layout.height);ctx.clip();ctx.translate(x,y);ctx.textBaseline='top';
        for(const op of layout.ops) {
          if(op.kind==='text') {
            ctx.save();ctx.font=font(op.weight,op.size);ctx.fillStyle=op.color;ctx.textAlign=op.align;ctx.fillText(op.text,op.x,op.y);ctx.restore();
          } else if(op.kind==='rect' && op.w>0 && op.h>0) {
            ctx.save();ctx.beginPath();const radius=Math.max(0,Math.min(op.r,op.w/2,op.h/2));
            if(radius && typeof ctx.roundRect==='function') ctx.roundRect(op.x,op.y,op.w,op.h,radius); else ctx.rect(op.x,op.y,op.w,op.h);
            if(op.fill){ctx.fillStyle=op.fill;ctx.fill();}if(op.stroke){ctx.strokeStyle=op.stroke;ctx.lineWidth=1;ctx.stroke();}ctx.restore();
          } else if(op.kind==='circle' && op.r>0) {
            ctx.save();ctx.beginPath();ctx.arc(op.x,op.y,op.r,0,Math.PI*2);ctx.fillStyle=op.fill;ctx.fill();ctx.restore();
          } else if(op.kind==='underline' && op.w>0) {
            ctx.save();ctx.beginPath();ctx.strokeStyle=op.color;ctx.lineWidth=1;ctx.moveTo(op.x,op.y);ctx.lineTo(op.x+op.w,op.y);ctx.stroke();ctx.restore();
          } else if(op.kind==='link-icon' && op.size>0) {
            ctx.save();ctx.beginPath();ctx.strokeStyle=op.color;ctx.lineWidth=1.8;
            ctx.lineCap='round';ctx.lineJoin='round';
            ctx.moveTo(op.x+op.size*.2,op.y+op.size*.8);ctx.lineTo(op.x+op.size*.8,op.y+op.size*.2);
            ctx.moveTo(op.x+op.size*.4,op.y+op.size*.2);ctx.lineTo(op.x+op.size*.8,op.y+op.size*.2);ctx.lineTo(op.x+op.size*.8,op.y+op.size*.6);
            ctx.stroke();ctx.restore();
          } else if(op.kind==='issue-icon' && op.size>0) {
            ctx.drawImage(op.image,op.x,op.y,op.size,op.size);
          } else if(op.kind==='jira-icon' && op.size>0) {
            // CC0 Jira mark used in the approved UX reference. Keep it as a
            // vector so it works even when the local slide font lacks glyphs.
            ctx.save();ctx.translate(op.x,op.y);ctx.scale(op.size/24,op.size/24);ctx.fillStyle=op.color;
            if(typeof Path2D==='function') {
              ctx.fill(new Path2D('M11.571 11.513H0a5.218 5.218 0 0 0 5.232 5.215h2.13v2.057A5.215 5.215 0 0 0 12.575 24V12.518a1.005 1.005 0 0 0-1.005-1.005zm5.723-5.756H5.736a5.215 5.215 0 0 0 5.215 5.214h2.129v2.058a5.218 5.218 0 0 0 5.215 5.214V6.758a1.001 1.001 0 0 0-1.001-1.001zM23.013 0H11.455a5.215 5.215 0 0 0 5.215 5.215h2.129v2.057A5.215 5.215 0 0 0 24 12.483V1.005A1.001 1.001 0 0 0 23.013 0Z'));
            } else {
              ctx.beginPath();ctx.moveTo(12,1);ctx.lineTo(23,12);ctx.lineTo(12,23);ctx.lineTo(1,12);ctx.closePath();ctx.fill();
            }
            ctx.restore();
          }
        }
      } finally {ctx.restore();}
      return globalLinks(layout,x,y,clipRect);
    }
    function drawLinks(ctx,layout,x,y,clipRect) { return draw(ctx,layout,x,y,clipRect); }
    function drawStatuses(ctx,layout,x,y,clipRect) { return draw(ctx,layout,x,y,clipRect); }
    return {safeUrl,measureLinks,drawLinks,measureStatuses,drawStatuses,globalLinks,contrast};
  }
  const linkVisuals=createLinkVisuals();
  /* Standalone theme resolver; copy this function inside createSlideEditor. */
  function createThemeResolver() {
    'use strict';

    const palettes = Object.freeze({
      blue: Object.freeze({groupBg:'#183C66', islandBg:'#112944', text:'#FFFFFF', accent:'#AEFF65', textMode:'auto'}),
      violet: Object.freeze({groupBg:'#49345F', islandBg:'#2B2138', text:'#FFFFFF', accent:'#AEFF65', textMode:'auto'}),
      green: Object.freeze({groupBg:'#254837', islandBg:'#142D21', text:'#FFFFFF', accent:'#AEFF65', textMode:'auto'}),
      graphite: Object.freeze({groupBg:'#272A2E', islandBg:'#111315', text:'#FFFFFF', accent:'#AEFF65', textMode:'auto'})
    });
    const hex = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
    const fail = (field,message,value) => ({field,message,value});

    function contrast(first,second) {
      if(!hex(first) || !hex(second)) return null;
      function luminance(value) {
        const channels=[1,3,5].map(i=>parseInt(value.slice(i,i+2),16)/255)
          .map(n=>n<=0.04045?n/12.92:Math.pow((n+0.055)/1.055,2.4));
        return .2126*channels[0]+.7152*channels[1]+.0722*channels[2];
      }
      const a=luminance(first), b=luminance(second);
      return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    }

    function autoInk(background) {
      if(!hex(background)) return null;
      return contrast('#000000',background)>=contrast('#FFFFFF',background) ? '#000000' : '#FFFFFF';
    }

    function makePalette(value) {
      if(typeof value==='string') {
        if(!Object.hasOwn(palettes,value)) return {palette:null,issues:[fail('themePalette','Неизвестная цветовая тема',value)]};
        return {palette:{...palettes[value],accentMode:'auto'},issues:[]};
      }
      if(!value || typeof value!=='object' || Array.isArray(value)) {
        return {palette:null,issues:[fail('themePalette','Выберите цветовую тему',value)]};
      }
      const issues=[];
      for(const key of ['groupBg','islandBg','text','accent']) {
        if(value[key]!==undefined && !hex(value[key])) issues.push(fail(key,'Укажите цвет в формате #RRGGBB',value[key]));
      }
      if(!hex(value.groupBg)) issues.push(fail('groupBg','Укажите цвет фона группы в формате #RRGGBB',value.groupBg));
      if(issues.length) return {palette:null,issues};
      const groupBg=value.groupBg, islandBg=value.islandBg ?? value.groupBg;
      const text=hex(value.text)?value.text:autoInk(groupBg);
      return {palette:{groupBg,islandBg,text,accent:value.accent ?? '#AEFF65',textMode:hex(value.text)?'fixed':'auto',accentMode:hex(value.accent)?'fixed':'auto'},issues:[]};
    }

    function resolveTheme(parent,item) {
      item=item && typeof item==='object' && !Array.isArray(item) ? item : {};
      const rawMode=item.themeMode;
      const mode=rawMode===undefined || rawMode===null || rawMode==='' ? 'inherit' : rawMode;
      if(!['inherit','auto','custom'].includes(mode)) {
        return {mode,palette:null,issues:[fail('themeMode','Неизвестный режим темы',rawMode)]};
      }
      if(mode==='auto') return {mode,palette:null,issues:[]};
      if(mode==='custom') {
        const result=makePalette(item.themePalette);
        return {mode,palette:result.palette,issues:result.issues};
      }
      // Missing theme fields in 236 mean inherited theme if one exists, old auto otherwise.
      if(!parent || !parent.palette) return {mode,palette:null,issues:[]};
      const result=makePalette(parent.palette);
      // Preserve the auto/fixed distinction when inheriting an already-resolved palette.
      if(result.palette && parent.palette.textMode==='auto') result.palette.textMode='auto';
      if(result.palette && parent.palette.accentMode==='auto') result.palette.accentMode='auto';
      return {mode,palette:result.palette,issues:result.issues};
    }
    const resolveGroupTheme = (parent,item) => resolveTheme(parent,item);
    const resolveElementTheme = (parent,item) => resolveTheme(parent,item);

    function resolveColor({explicit,mode,theme,property,fallback,background,legacyDefault=false}={}) {
      const issues=[];
      if(mode!==undefined && !['inherit','auto','explicit'].includes(mode)) {
        issues.push(fail('colorMode','Неизвестный режим цвета',mode));
      }
      let safeFallback=fallback;
      if(!hex(safeFallback)) {
        issues.push(fail(property || 'color','Некорректный резервный цвет',fallback));
        safeFallback='#FFFFFF';
      }
      let value=safeFallback,source='fallback';
      const explicitProvided=explicit!==undefined && explicit!==null && explicit!=='';
      const chooseExplicit=mode!=='inherit' && mode!=='auto' && explicitProvided;
      if(chooseExplicit) {
        if(hex(explicit)) { value=explicit;source='explicit'; }
        else { source='invalid';issues.push(fail(property || 'color','Укажите цвет в формате #RRGGBB',explicit)); }
      } else if(mode!=='inherit' && mode!=='auto' && mode==='explicit') {
        value=safeFallback;source='fallback';
      } else if(property==='text' && hex(background) &&
                (mode==='auto' || !theme?.palette || theme.palette.textMode==='auto')) {
        // Automatic foreground is computed against what is actually painted,
        // including outside labels on the slide or parent background.
        value=autoInk(background);source='auto-contrast';
      } else if(mode!=='auto' && theme?.palette && hex(theme.palette[property])) {
        value=theme.palette[property];source='theme';
      } else if(legacyDefault) {
        // Old highlights without a stored color are green only in the absence
        // of an inherited theme. Absence is not a user's explicit color choice.
        value=safeFallback;source='legacy-default';
      }
      const ratio=hex(background)?contrast(value,background):null;
      const warning=ratio!==null && ratio<4.5;
      return {color:value,source,contrast:ratio,warning,issues};
    }

    return {palettes,contrast,autoInk,resolveGroupTheme,resolveElementTheme,resolveColor};
  }
  const themes=createThemeResolver();
  /**
   * Pure planning visuals for the FCRM slide editor.
   * Copy createPlanVisuals inside createSlideEditor: it intentionally imports nothing.
   * Coordinates are logical slide pixels; measurement and drawing share the same ops.
   */
  function createPlanVisuals() {
    'use strict';
    const DAY = 86400000;
    const FONT = '"FCRM Slide Display", Arial, sans-serif';
    const MONTHS = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
    const SHORT = ['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'];
    const WEEKDAYS = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
    const DEFAULT_COLORS = ['#2559F6','#AEFF65','#A989EF','#6A9CFC','#FF785E'];
    const isWeight = n => [300,400,700].includes(Number(n));
    const font = (value, size, fallback=400) => (isWeight(value)?Number(value):fallback)+' '+size+'px '+FONT;
    const color = (value,fallback) => /^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback;
    function resolvePalette(opts) {
      const p=opts?.palette || {};
      const accents=Array.isArray(p.accents) ? p.accents.filter(v=>/^#[0-9a-f]{6}$/i.test(v)) : [];
      return {surface:color(p.surface,'#101216'),background:color(p.background,'#1d1f23'),text:color(p.text,'#ffffff'),
        muted:color(p.muted,'#aeb4bd'),mutedText:color(p.mutedText,'#b9bec5'),
        faded:color(p.faded,'#899099'),line:color(p.line,'#363a41'),
        axis:color(p.axis,'#4b4f56'),accents:accents.length?accents:DEFAULT_COLORS};
    }
    const addIssue = (issues,code,message,entityId='',severity='error') => {
      if (!issues.some(i=>i.code===code && i.entityId===entityId && i.message===message)) issues.push({code,message,entityId,severity});
    };

    // setUTCFullYear avoids Date.UTC's 1900 offset for years 0001..0099.
    function utcDate(year, monthIndex, day) {
      const d = new Date(0);
      d.setUTCHours(0,0,0,0);d.setUTCFullYear(year,monthIndex,day);
      return d;
    }
    function parseDay(value) {
      const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ''));
      if (!m) return null;
      const y=Number(m[1]), month=Number(m[2]), day=Number(m[3]);
      if (y<1 || y>9999 || month<1 || month>12 || day<1 || day>31) return null;
      const date=utcDate(y,month-1,day);
      if (date.getUTCFullYear()!==y || date.getUTCMonth()!==month-1 || date.getUTCDate()!==day) return null;
      return Math.floor(date.getTime()/DAY);
    }
    function dayParts(ordinal) {
      const d=new Date(ordinal*DAY);
      return {year:d.getUTCFullYear(),month:d.getUTCMonth()+1,day:d.getUTCDate(),weekday:(d.getUTCDay()+6)%7};
    }
    function isoDay(ordinal) {
      const p=dayParts(ordinal);
      if (p.year<1 || p.year>9999) return '';
      return String(p.year).padStart(4,'0')+'-'+String(p.month).padStart(2,'0')+'-'+String(p.day).padStart(2,'0');
    }
    function labelDay(ordinal) {
      const p=dayParts(ordinal);
      return String(p.day).padStart(2,'0')+'.'+String(p.month).padStart(2,'0')+'.'+String(p.year).padStart(4,'0');
    }
    function firstDay(year,month) { return Math.floor(utcDate(year,month-1,1).getTime()/DAY); }
    function nextMonth(year,month) { return month===12 ? {year:year+1,month:1} : {year,month:month+1}; }
    function monthCountDays(year,month) { const next=nextMonth(year,month); return firstDay(next.year,next.month)-firstDay(year,month); }
    function monday(ordinal) { return ordinal-dayParts(ordinal).weekday; }
    function wrap(ctx,value,width,style) {
      ctx.font=style;
      const lines=[]; const safe=Math.max(1,width);
      for (const paragraph of String(value ?? '').replace(/\r/g,'').split('\n')) {
        if (!paragraph) { lines.push('');continue; }
        let line='';
        const tokens=relaxBoundGroups(ctx,paragraph,safe).match(/[^\s\u00a0]+(?:\u00a0[^\s\u00a0]+)*|[^\S\u00a0]+/gu)||[];
        for (const token of tokens) {
          if (/^[^\S\u00a0]+$/u.test(token) && !line) continue;
          if (ctx.measureText(line+token).width<=safe) { line+=token;continue; }
          if (line) { lines.push(line.trimEnd());line=''; }
          if (/^[^\S\u00a0]+$/u.test(token)) continue;
          let part='';
          for (const ch of token) {
            if (part && ctx.measureText(part+ch).width>safe) { lines.push(part);part=ch; }
            else part+=ch;
          }
          line=part;
        }
        lines.push(line.trimEnd());
      }
      return lines;
    }
    function text(ops,text,x,y,size,weight,ink='#fff',align='left',metadata={}) { ops.push({kind:'text',text:String(text),x,y,size,weight,ink,align,...metadata}); }
    function rect(ops,x,y,w,h,fill,r=0,stroke='',strokeWidth=1,secondStroke='',secondStrokeWidth=1) {
      ops.push({kind:'rect',x,y,w,h,fill,r,stroke,strokeWidth,secondStroke,secondStrokeWidth});
    }
    function line(ops,x1,y1,x2,y2,stroke='#42464d',width=1) { ops.push({kind:'line',x1,y1,x2,y2,stroke,width}); }
    function contrastInk(hex) {
      const c=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
      const L=.2126*c[0]+.7152*c[1]+.0722*c[2];
      // Compare the contrast of the exact colors returned. Pure black and white
      // guarantee at least 4.5:1 for every opaque sRGB background.
      return (L+.05)/.05 >= 1.05/(L+.05) ? '#000000' : '#ffffff';
    }
    function contrastRatio(a,b) {
      const luminance=hex=>{
        const c=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
        return .2126*c[0]+.7152*c[1]+.0722*c[2];
      };
      const l1=luminance(a),l2=luminance(b);
      return (Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05);
    }
    function checkPalette(issues,palette,calendar) {
      const pairs=[['текста',palette.text,palette.background],['подписей периода',palette.mutedText,palette.background]];
      if(calendar)pairs.push(['дат',palette.text,palette.surface],['дней недели',palette.muted,palette.surface],['дат соседнего месяца',palette.faded,palette.surface]);
      for(const [name,ink,background] of pairs) {
        if(contrastRatio(ink,background)<4.5)
          addIssue(issues,'text-contrast','Цвет '+name+' слабо различим на выбранном фоне','','warning');
      }
    }
    function drawOps(ctx,layout,x,y) {
      ctx.save();ctx.translate(x,y);ctx.textBaseline='top';
      for (const op of layout.ops) {
        if (op.kind==='text') {
          ctx.save();ctx.textAlign=op.align;ctx.font=font(op.weight,op.size);ctx.fillStyle=op.ink;ctx.fillText(op.text,op.x,op.y);ctx.restore();
        } else if (op.kind==='line') {
          ctx.save();ctx.beginPath();ctx.moveTo(op.x1,op.y1);ctx.lineTo(op.x2,op.y2);ctx.strokeStyle=op.stroke;ctx.lineWidth=op.width;ctx.stroke();ctx.restore();
        } else if (op.kind==='rect' && op.w>0 && op.h>0) {
          ctx.save();
          function boxPath(inset) {
            const w=op.w-2*inset,h=op.h-2*inset;
            if(w<=0 || h<=0)return false;
            const r=Math.max(0,Math.min(op.r-inset,w/2,h/2));ctx.beginPath();
            if(r && typeof ctx.roundRect==='function')ctx.roundRect(op.x+inset,op.y+inset,w,h,r);
            else ctx.rect(op.x+inset,op.y+inset,w,h);
            return true;
          }
          if(op.fill && boxPath(0)){ctx.fillStyle=op.fill;ctx.fill();}
          // Strokes are inset by half their actual width: a visible 4px gap
          // remains 4px even for an outer 4px + inner 2px contrast outline.
          if(op.stroke) {
            const sw=Math.min(op.strokeWidth||1,op.w,op.h);
            if(boxPath(sw/2)){ctx.strokeStyle=op.stroke;ctx.lineWidth=sw;ctx.stroke();}
          }
          if(op.secondStroke) {
            const sw=Math.min(op.secondStrokeWidth||1,op.w,op.h);
            if(boxPath(sw/2)){ctx.strokeStyle=op.secondStroke;ctx.lineWidth=sw;ctx.stroke();}
          }
          ctx.restore();
        }
      }
      ctx.restore();
    }
    function safeText(ctx,ops,value,x,y,width,size,weight,ink,issues,id) {
      const style=font(weight,size),lines=wrap(ctx,value,width,style),lh=size+3;
      for(let i=0;i<lines.length;i++) {
        if(ctx.measureText(lines[i]).width>width+.05) addIssue(issues,'text-width','Текст «'+String(value)+'» не помещается по ширине',id);
        text(ops,lines[i],x,y+i*lh,size,weight,ink);
      }
      return Math.max(1,lines.length)*lh;
    }
    function eventRanges(events,issues,palette) {
      if (!Array.isArray(events)) { addIssue(issues,'events-invalid','Список событий календаря не распознан');return []; }
      const valid=[];
      for(let i=0;i<events.length;i++) {
        const e=events[i] || {}, id=String(e.id ?? 'event-'+i), title=String(e.label ?? '');
        const start=parseDay(e.start), end=e.end ? parseDay(e.end) : start;
        if(start===null || end===null || end<start) {
          addIssue(issues,'event-date','Проверьте даты события «'+(title || 'без названия')+'»',id);continue;
        }
        const fallback=palette.accents[i%palette.accents.length], fill=color(e.color,fallback);
        if(e.color && fill!==e.color) addIssue(issues,'event-color','Проверьте цвет события «'+(title || 'без названия')+'»',id);
        if(Math.min(contrastRatio(fill,palette.surface),contrastRatio(fill,palette.background))<3)
          addIssue(issues,'event-contrast','Цвет события «'+(title || 'без названия')+'» плохо различим на фоне календаря',id,'warning');
        valid.push({id,label:title,start,end,fill,number:i+1,dateWeight:e.dateWeight,labelWeight:e.labelWeight});
      }
      return valid;
    }
    // An event occupies one lane for the entire clipped week, including when
    // other events begin or end inside it. Thus each run stays continuous and
    // overlapping intervals remain separate rather than overwriting one another.
    function weekSegments(events,start,end) {
      const segments=events.filter(e=>e.end>=start && e.start<=end)
        .map((event,index)=>({event,index,start:Math.max(event.start,start),end:Math.min(event.end,end)}))
        .sort((a,b)=>a.start-b.start || b.end-a.end || a.index-b.index);
      const laneEnds=[];
      for(const segment of segments) {
        let lane=laneEnds.findIndex(previousEnd=>previousEnd<segment.start);
        if(lane<0)lane=laneEnds.length;
        segment.lane=lane;laneEnds[lane]=segment.end;
      }
      return segments;
    }
    function bandStyle(fill,palette,neighbors=[palette.surface,palette.background]) {
      if(neighbors.every(neighbor=>contrastRatio(fill,neighbor)>=3))return {stroke:'',strokeWidth:1};
      // Choose the outline with the strongest worst-case contrast against all
      // adjacent surfaces, including gaps between weekly calendar cells.
      const candidates=['#000000','#ffffff'].map(stroke=>({stroke,score:Math.min(...neighbors.map(neighbor=>contrastRatio(stroke,neighbor)))}));
      candidates.sort((a,b)=>b.score-a.score);
      if(candidates[0].score>=3)return {stroke:candidates[0].stroke,strokeWidth:3};
      // Opposite light/dark neighboring surfaces cannot always share one high-
      // contrast outline. With fully inset strokes, a 4px black stroke followed
      // by a 2px white stroke leaves two pixels of each color visible.
      return {stroke:'#000000',strokeWidth:4,secondStroke:'#ffffff',secondStrokeWidth:2};
    }
    function drawEventBand(ctx,ops,segment,x,y,w,issues,palette,axisWeight) {
      const fill=segment.event.fill;
      const style=bandStyle(fill,palette),number=String(segment.event.number);
      rect(ops,x,y,w,24,fill,5,style.stroke,style.strokeWidth,style.secondStroke,style.secondStrokeWidth);
      const pad=4;
      ctx.font=font(axisWeight,16);
      if(ctx.measureText(number).width>w-2*pad)
        addIssue(issues,'event-number-width','Номер события «'+(segment.event.label || 'без названия')+'» не помещается',segment.event.id);
      else text(ops,number,x+pad,y+4,16,axisWeight,contrastInk(fill),'left',{entityId:segment.event.id,role:'event-number'});
    }
    function finishLayout(result,opts) {
      result.height=Math.max(1,result.height);
      const limit=Number(opts?.maxHeight);
      if(opts?.maxHeight!==undefined && Number.isFinite(limit) && result.height>limit+.01)
        addIssue(result.issues,'height','Календарь или график не помещается по высоте');
      return result;
    }
    function calendarPeriod(calendar,issues) {
      const mode=calendar?.mode || 'month';
      if(!['week','month','quarter','three-months'].includes(mode)) {addIssue(issues,'mode','Неизвестный вид календаря');return null;}
      if(mode==='week') {
        const selected=parseDay(calendar.weekStart);
        if(selected===null){addIssue(issues,'period','Выберите корректную дату недели');return null;}
        const first=monday(selected);
        if(!isoDay(first) || !isoDay(first+6)){addIssue(issues,'period','Неделя выходит за допустимые даты');return null;}
        return {mode,start:first,end:first+6,months:[]};
      }
      const year=Number(calendar.year),m=Number(calendar.month),q=Number(calendar.quarter);
      if(!Number.isInteger(year)||year<1||year>9999) {addIssue(issues,'period','Укажите год календаря от 1 до 9999');return null;}
      if(mode==='quarter' && (!Number.isInteger(q)||q<1||q>4)) {addIssue(issues,'period','Выберите квартал Q1–Q4');return null;}
      if(mode!=='quarter' && (!Number.isInteger(m)||m<1||m>12)) {addIssue(issues,'period','Выберите месяц календаря');return null;}
      let month=mode==='quarter'?(q-1)*3+1:m, y=year;const count=mode==='month'?1:3,months=[];
      for(let i=0;i<count;i++) {
        if(y>9999) {addIssue(issues,'period','Период календаря выходит за допустимый год');return null;}
        months.push({year:y,month});({year:y,month}=nextMonth(y,month));
      }
      const last=months[months.length-1],start=firstDay(months[0].year,months[0].month);
      return {mode,start,end:firstDay(last.year,last.month)+monthCountDays(last.year,last.month)-1,months};
    }
    function periodLabel(period,calendar) {
      if(period.mode==='week') return 'Неделя · '+labelDay(period.start)+' – '+labelDay(period.end);
      if(period.mode==='quarter') return 'Квартал Q'+Number(calendar.quarter)+' · '+Number(calendar.year);
      const first=period.months[0],last=period.months[period.months.length-1];
      if(period.mode==='month') return MONTHS[first.month-1]+' '+first.year;
      return 'Три месяца подряд · '+MONTHS[first.month-1]+' '+first.year+' – '+MONTHS[last.month-1]+' '+last.year;
    }
    function measureCalendar(ctx,calendar,width,opts={}) {
      calendar=calendar||{};width=Math.max(1,Number(width)||1);
      const palette=resolvePalette(opts);
      const issues=[],ops=[],cells=[],segments=[],period=calendarPeriod(calendar,issues),events=eventRanges(calendar.events ?? [],issues,palette);
      const result={kind:'calendar',width,height:0,issues,ops,cells,segments,period};
      checkPalette(issues,palette,true);
      if(width<190) addIssue(issues,'width','Календарю нужно больше места по ширине');
      let y=0;
      if(calendar.title) {y+=safeText(ctx,ops,calendar.title,0,y,width,16,calendar.titleWeight ?? 700,palette.text,issues,'title')+6;}
      if(!period) {text(ops,'Выберите период календаря',0,y,14,calendar.axisWeight,palette.muted);result.height=y+22;return finishLayout(result,opts);}
      const visible=events.filter(e=>e.end>=period.start && e.start<=period.end);
      result.periodLabel=periodLabel(period,calendar);
      y+=safeText(ctx,ops,result.periodLabel,0,y,width,16,calendar.axisWeight,palette.mutedText,issues,'axis')+5;
      const view=calendarViewSetting(calendar);
      if(view.view==='compact') {
        function runs(start,end) {const out=[];let last=null;for(let d=start;d<=end;d++){const es=visible.filter(e=>d>=e.start && d<=e.end),key=es.length>1?es.map(e=>e.number).join(' + '):'';if(!key){last=null;continue;}if(last && last.key===key && last.end===d-1)last.end=d;else{last={start:d,end:d,key};out.push(last);}}return out;}
        function runLabel(r){return labelDay(r.start)+(r.end===r.start?'':' – '+labelDay(r.end))+': события '+r.key;}
        function details(rs,x,top,w){for(const r of rs)top+=safeText(ctx,ops,runLabel(r),x,top,w,14,calendar.legendWeight,palette.mutedText,issues,'overlap')+3;return top;}
        function dayCell(day,x,top,w,h,belongs=true){const es=belongs?visible.filter(e=>day>=e.start && day<=e.end):[];if(es.length){const fill=es[0].fill,st=bandStyle(fill,palette);rect(ops,x+1,top+1,Math.max(1,w-2),h-2,fill,4,st.stroke,st.strokeWidth,st.secondStroke,st.secondStrokeWidth);}const ink=es.length?contrastInk(es[0].fill):belongs?palette.text:palette.faded;const date=String(dayParts(day).day),reserve=es.length>1?7:0;ctx.font=font(calendar.axisWeight,16);if(ctx.measureText(date).width>w-reserve-2)addIssue(issues,'date-width','Дата и отметка пересечения не помещаются: увеличьте ширину календаря');text(ops,date,x+(w-reserve)/2,top+3,16,calendar.axisWeight,ink,'center');if(es.length>1)text(ops,'+',x+w-1,top+1,9,700,ink,'right');cells.push({date:isoDay(day),ordinal:day,x,y:top,w,h,inMonth:belongs,eventIds:es.map(e=>e.id)});}
        if(period.mode==='week'){const gap=4,cw=(width-gap*6)/7,ch=48;if(cw<25)addIssue(issues,'width','Неделя календаря не помещается по ширине');for(let i=0;i<7;i++){const xx=i*(cw+gap);ctx.font=font(calendar.axisWeight,16);if(ctx.measureText(WEEKDAYS[i]).width>cw-4)addIssue(issues,'weekday-width','Названия дней недели не помещаются');rect(ops,xx,y,cw,ch,palette.surface,6);text(ops,WEEKDAYS[i],xx+cw/2,y+4,16,calendar.axisWeight,palette.muted,'center');dayCell(period.start+i,xx+2,y+23,cw-4,23);}y=details(runs(period.start,period.end),0,y+ch+6,width)+6;}
        else {const cols=period.months.length===1?1:Math.max(1,Math.min(3,Math.floor((width+10)/200))),gap=10,cw=(width-gap*(cols-1))/cols;
          const models=period.months.map(month=>{const first=firstDay(month.year,month.month),start=monday(first),length=monthCountDays(month.year,month.month),weeks=Math.ceil((first-start+length)/7),rs=runs(first,first+length-1);let extra=0;for(const run of rs){ctx.font=font(calendar.legendWeight,14);extra+=Math.max(1,wrap(ctx,runLabel(run),cw-16,ctx.font).length)*17+3;}return {month,first,start,length,weeks,rs,height:61+weeks*25+extra};});
          const rows=Math.ceil(models.length/cols),rowHeights=Array.from({length:rows},(_,i)=>Math.max(...models.slice(i*cols,(i+1)*cols).map(m=>m.height))),rowYs=[];let total=0;for(const h of rowHeights){rowYs.push(total);total+=h+gap;}
          models.forEach((m,index)=>{const xx=(index%cols)*(cw+gap),yy=y+rowYs[Math.floor(index/cols)],cell=(cw-16)/7;rect(ops,xx,yy,cw,rowHeights[Math.floor(index/cols)],palette.surface,8);const name=MONTHS[m.month.month-1]+' '+m.month.year;ctx.font=font(calendar.axisWeight,16);if(ctx.measureText(name).width>cw-12)addIssue(issues,'month-title','Название месяца не помещается по ширине');text(ops,name,xx+cw/2,yy+9,16,calendar.axisWeight,palette.text,'center');WEEKDAYS.forEach((v,i)=>{ctx.font=font(calendar.axisWeight,16);if(ctx.measureText(v).width>cell-4)addIssue(issues,'weekday-width','Названия дней недели не помещаются');text(ops,v,xx+8+cell*(i+.5),yy+32,16,calendar.axisWeight,palette.muted,'center');});for(let row=0;row<m.weeks;row++)for(let col=0;col<7;col++){const d=m.start+row*7+col;dayCell(d,xx+8+col*cell,yy+53+row*25,cell,24,d>=m.first && d<m.first+m.length);}details(m.rs,xx+8,yy+53+m.weeks*25,cw-16);});y+=Math.max(0,total-gap)+8;
        }
      } else if(period.mode==='week') {
        const gap=4,cw=(width-gap*6)/7,week=weekSegments(visible,period.start,period.end);
        const laneCount=week.reduce((maximum,segment)=>Math.max(maximum,segment.lane+1),0);
        // 4px top + 16px weekday + 4px + 16px date + 4px gap,
        // 24px per identified event with 4px lane gaps, then 4px bottom.
        const ch=laneCount ? 48+laneCount*24+(laneCount-1)*4 : 48;
        if(cw<25)addIssue(issues,'width','Неделя календаря не помещается по ширине');
        for(let i=0;i<7;i++) {
          const day=period.start+i,xx=i*(cw+gap),matches=visible.filter(e=>day>=e.start && day<=e.end);
          ctx.font=font(calendar.axisWeight,16);if(ctx.measureText(WEEKDAYS[i]).width>cw-4)addIssue(issues,'weekday-width','Названия дней недели не помещаются');
          ctx.font=font(calendar.axisWeight,16);if(ctx.measureText(String(dayParts(day).day)).width>cw-4)addIssue(issues,'date-width','Даты календаря не помещаются');
          rect(ops,xx,y,cw,ch,palette.surface,6);
          text(ops,WEEKDAYS[i],xx+cw/2,y+4,16,calendar.axisWeight,palette.muted,'center');
          text(ops,String(dayParts(day).day),xx+cw/2,y+24,16,calendar.axisWeight,palette.text,'center');
          cells.push({date:isoDay(day),ordinal:day,x:xx,y,w:cw,h:ch,eventIds:matches.map(e=>e.id)});
        }
        for(const segment of week) {
          const col=segment.start-period.start,span=segment.end-segment.start+1;
          const sx=col*(cw+gap)+4,sy=y+44+segment.lane*28,sw=Math.max(0,span*cw+(span-1)*gap-8);
          drawEventBand(ctx,ops,segment,sx,sy,sw,issues,palette,calendar.axisWeight);
          segments.push({id:segment.event.id,number:segment.event.number,start:isoDay(segment.start),end:isoDay(segment.end),lane:segment.lane,x:sx,y:sy,w:sw,h:24});
        }
        y+=ch+8;
      } else {
        const cols=period.months.length===1 ? 1 : Math.max(1,Math.min(3,Math.floor((width+10)/200)));
        const gap=10,cw=(width-gap*(cols-1))/cols, rows=Math.ceil(period.months.length/cols);
        const monthModels=period.months.map(month=>{
          const first=firstDay(month.year,month.month),start=monday(first),length=monthCountDays(month.year,month.month);
          const weeks=Array.from({length:Math.ceil((first-start+length)/7)},(_,row)=>{
            const weekStart=start+row*7,from=Math.max(first,weekStart),to=Math.min(first+length-1,weekStart+6);
            const week=from<=to?weekSegments(visible,from,to):[];
            const laneCount=week.reduce((maximum,segment)=>Math.max(maximum,segment.lane+1),0);
            // 4px top + 16px date + 4px gap + 24px per identified
            // event, 4px between event lanes, and 4px bottom.
            const height=laneCount ? 28+laneCount*24+(laneCount-1)*4 : 30;
            return {weekStart,segments:week,laneCount,height};
          });
          return {month,first,start,length,weeks,height:61+weeks.reduce((sum,week)=>sum+week.height,0)};
        });
        const rowHeights=Array.from({length:rows},(_,row)=>Math.max(...monthModels.slice(row*cols,(row+1)*cols).map(model=>model.height)));
        const rowYs=[];let total=0;
        for(const rowHeight of rowHeights) {rowYs.push(total);total+=rowHeight+gap;}
        for(let mi=0;mi<monthModels.length;mi++) {
          const model=monthModels[mi],month=model.month,xx=(mi%cols)*(cw+gap),yy=y+rowYs[Math.floor(mi/cols)],ch=rowHeights[Math.floor(mi/cols)];
          rect(ops,xx,yy,cw,ch,palette.surface,8);
          const title=MONTHS[month.month-1]+' '+month.year;
          ctx.font=font(calendar.axisWeight,16);
          if(ctx.measureText(title).width>cw-12)addIssue(issues,'month-title','Название месяца не помещается по ширине');
          text(ops,title,xx+cw/2,yy+9,16,calendar.axisWeight,palette.text,'center');
          const cell=(cw-16)/7,gy=yy+53;
          WEEKDAYS.forEach((v,i)=>{
            ctx.font=font(calendar.axisWeight,16);if(ctx.measureText(v).width>cell-4)addIssue(issues,'weekday-width','Названия дней недели не помещаются');
            text(ops,v,xx+8+cell*(i+.5),yy+32,16,calendar.axisWeight,palette.muted,'center');
          });
          let cy=gy;
          for(const week of model.weeks) {
            for(const segment of week.segments) {
              const col=segment.start-week.weekStart,span=segment.end-segment.start+1;
              const sx=xx+8+col*cell+1,sy=cy+24+segment.lane*28,sw=Math.max(0,span*cell-2);
              drawEventBand(ctx,ops,segment,sx,sy,sw,issues,palette,calendar.axisWeight);
              segments.push({id:segment.event.id,number:segment.event.number,start:isoDay(segment.start),end:isoDay(segment.end),lane:segment.lane,x:sx,y:sy,w:sw,h:24});
            }
            for(let col=0;col<7;col++) {
              const d=week.weekStart+col,parts=dayParts(d),cx=xx+8+col*cell,belongs=d>=model.first && d<model.first+model.length;
              const matches=belongs?visible.filter(e=>d>=e.start && d<=e.end):[];
              ctx.font=font(calendar.axisWeight,16);if(ctx.measureText(String(parts.day)).width>cell-4)addIssue(issues,'date-width','Даты календаря не помещаются');
              const ink=belongs?palette.text:palette.faded;
              text(ops,String(parts.day),cx+cell/2,cy+4,16,calendar.axisWeight,ink,'center');
              cells.push({date:isoDay(d),ordinal:d,x:cx,y:cy,w:cell,h:week.height,inMonth:belongs,eventIds:matches.map(e=>e.id)});
            }
            cy+=week.height;
          }
        }
        y+=Math.max(0,total-gap)+8;
      }
      if(visible.length) {
        line(ops,0,y,width,y,palette.line);y+=8;const cols=view.legendColumns,gap=10,colWidth=(width-gap*(cols-1))/cols;if(colWidth<100)addIssue(issues,'legend-width','Легенде не хватает ширины: выберите меньше столбцов');
        for(let base=0;base<visible.length;base+=cols){const rows=visible.slice(base,base+cols).map((e,index)=>{const x=index*(colWidth+gap),code=String(e.number);ctx.font=font(calendar.axisWeight,16);const mw=Math.max(24,ctx.measureText(code).width+8),style=bandStyle(e.fill,palette,[palette.background]);const dates=labelDay(e.start)+(e.end===e.start?'':' – '+labelDay(e.end)),label=e.label?' · '+e.label:'',tx=x+mw+8,tw=Math.max(1,colWidth-mw-8);ctx.font=font(e.dateWeight ?? calendar.axisWeight,16);const dw=ctx.measureText(dates).width;ctx.font=font(e.labelWeight ?? calendar.legendWeight,16);const lw=ctx.measureText(label).width;let h=24;if(dw+lw<=tw && !/[\r\n]/.test(label)){text(ops,dates,tx,y+3,16,e.dateWeight ?? calendar.axisWeight,palette.mutedText);if(label)text(ops,label,tx+dw,y+3,16,e.labelWeight ?? calendar.legendWeight,palette.text);}else{let cursor=y;cursor+=safeText(ctx,ops,dates,tx,cursor,tw,16,e.dateWeight ?? calendar.axisWeight,palette.mutedText,issues,e.id);if(e.label)cursor+=safeText(ctx,ops,e.label,tx,cursor,tw,16,e.labelWeight ?? calendar.legendWeight,palette.text,issues,e.id);h=Math.max(24,cursor-y);}rect(ops,x,y,mw,24,e.fill,5,style.stroke,style.strokeWidth,style.secondStroke,style.secondStrokeWidth);text(ops,code,x+mw/2,y+4,16,calendar.axisWeight,contrastInk(e.fill),'center',{entityId:e.id,role:'legend-number'});return {id:e.id,number:e.number,x,y,w:colWidth,h};});segments.push(...rows);y+=Math.max(...rows.map(r=>r.h))+4;}
      }
      result.height=y;return finishLayout(result,opts);
    }
    function measureGantt(ctx,gantt,width,opts={}) {
      gantt=gantt||{};width=Math.max(1,Number(width)||1);
      const palette=resolvePalette(opts);
      const issues=[],ops=[],rows=[],start=parseDay(gantt.start),end=parseDay(gantt.end);
      const result={kind:'gantt',width,height:0,issues,ops,rows,period:null};
      checkPalette(issues,palette,false);
      if(width<250)addIssue(issues,'width','Графику Ганта нужно больше места по ширине');
      let y=0;
      if(gantt.title) y+=safeText(ctx,ops,gantt.title,0,y,width,16,gantt.titleWeight ?? 700,palette.text,issues,'title')+6;
      if(start===null || end===null || end<start) {
        addIssue(issues,'period','Проверьте начало и конец периода графика');text(ops,'Выберите период графика',0,y,14,gantt.axisWeight,palette.muted);result.height=y+22;return finishLayout(result,opts);
      }
      result.period={start,end};
      result.periodLabel=labelDay(start)+' – '+labelDay(end);
      y+=safeText(ctx,ops,result.periodLabel,0,y,width,16,gantt.axisWeight,palette.mutedText,issues,'axis')+5;
      if(!Array.isArray(gantt.activities))addIssue(issues,'activities-invalid','Список активностей не распознан');
      const activities=Array.isArray(gantt.activities)?gantt.activities:[],left=Math.max(75,Math.min(150,width*.32)),timelineWidth=Math.max(1,width-left),days=end-start+1;
      const dayX=d=>left+(d-start)/days*timelineWidth;
      const startP=dayParts(start),endP=dayParts(end),firstIndex=startP.year*12+startP.month-1,lastIndex=endP.year*12+endP.month-1;
      const ticks=Math.max(1,Math.floor(timelineWidth/85)),step=Math.max(1,Math.ceil((lastIndex-firstIndex+1)/ticks));
      line(ops,left,y+26,width,y+26,palette.axis);
      for(let index=firstIndex;index<=lastIndex;index+=step) {
        const yy=Math.floor(index/12),mm=(index%12)+1,d=Math.max(start,firstDay(yy,mm)),xx=dayX(d);
        const label=SHORT[mm-1]+((mm===1||startP.year!==endP.year)?' '+yy:'');
        ctx.font=font(gantt.axisWeight,16);const labelWidth=ctx.measureText(label).width;
        if(labelWidth>timelineWidth)addIssue(issues,'axis-width','Подпись шкалы графика не помещается');
        text(ops,label,Math.max(left,Math.min(width-labelWidth,xx+2)),y+5,16,gantt.axisWeight,palette.mutedText);
        line(ops,xx,y+22,xx,y+27,palette.axis);
      }
      y+=30;
      for(let i=0;i<activities.length;i++) {
        const a=activities[i]||{},id=String(a.id ?? 'activity-'+i),label=String(a.label ?? ''),aStart=parseDay(a.start),aEnd=parseDay(a.end);
        const textLines=wrap(ctx,label,left-10,font(a.labelWeight,16)),rowHeight=Math.max(36,textLines.length*19+10);
        const top=y;
        textLines.forEach((t,index)=>{
          ctx.font=font(a.labelWeight,16);if(ctx.measureText(t).width>left-10+.05)addIssue(issues,'activity-title','Название активности не помещается по ширине',id);
          text(ops,t,0,top+5+index*19,16,a.labelWeight,palette.text);
        });
        line(ops,0,top+rowHeight,width,top+rowHeight,palette.line);
        if(aStart===null||aEnd===null||aEnd<aStart) {
          addIssue(issues,'activity-date','Проверьте даты активности «'+(label||'без названия')+'»',id);
        } else {
          const fallback=palette.accents[i%palette.accents.length],fill=color(a.color,fallback);
          if(a.color && fill!==a.color)addIssue(issues,'activity-color','Проверьте цвет активности «'+(label||'без названия')+'»',id);
          if(contrastRatio(fill,palette.background)<3)
            addIssue(issues,'activity-contrast','Цвет активности «'+(label||'без названия')+'» плохо различим на фоне графика',id,'warning');
          const clippedStart=Math.max(start,aStart),clippedEnd=Math.min(end,aEnd),intersects=clippedStart<=clippedEnd;
          let x1=intersects?dayX(clippedStart):(aEnd<start?left:width-4),x2=intersects?dayX(clippedEnd+1):(aEnd<start?left+4:width);
          x1=Math.max(left,Math.min(width,x1));x2=Math.max(x1,Math.min(width,x2));
          const outline=contrastRatio(fill,palette.background)<3?contrastInk(palette.background):'';
          rect(ops,x1,top+8,Math.max(1,x2-x1),Math.min(16,rowHeight-12),fill,5,outline,outline?3:1);
          const clippedLeft=aStart<start,clippedRight=aEnd>end;
          if(clippedLeft) text(ops,'‹',Math.max(left,x1)+2,top+7,14,gantt.axisWeight,contrastInk(fill));
          if(clippedRight) text(ops,'›',Math.min(width,x2)-2,top+7,14,gantt.axisWeight,contrastInk(fill),'right');
          rows.push({id,x:x1,y:top+8,w:Math.max(1,x2-x1),h:Math.min(16,rowHeight-12),start:aStart,end:aEnd,clippedLeft,clippedRight,intersects});
        }
        y+=rowHeight;
      }
      result.height=y;return finishLayout(result,opts);
    }
    return {
      parseDay,isoDay,dayParts,monday,calendarPeriod,periodLabel,
      measureCalendar,drawCalendar:(ctx,layout,x,y)=>drawOps(ctx,layout,x,y),
      measureGantt,drawGantt:(ctx,layout,x,y)=>drawOps(ctx,layout,x,y)
    };
  }
  const planVisuals=createPlanVisuals();
  function createAnalyticsVisuals() {
    const colors=['#AEFF65','#6A9CFC','#A989EF','#FA0F55','#FFCA56','#48D7B3'];
    const hex=(v,f)=>/^#[0-9a-f]{6}$/i.test(v || '')?v:f;
    function rows(data) {return String(data || '').replace(/\r/g,'').split('\n').filter(line=>line.trim()).map(line=>line.split(line.includes('\t')?'\t':';').map(v=>v.trim()));}
    function numeric(value) {let s=String(value ?? '').trim().replace(/\s/g,'').replace(',','.');if(!s)return null;if(s.endsWith('%'))s=s.slice(0,-1);if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s))return NaN;const n=Number(s);return Number.isFinite(n) && Math.abs(n)<=1e15?n:NaN;}
    function fmt(n){return Number(n.toPrecision(10)).toLocaleString('ru-RU',{maximumFractionDigits:2});}
    function measure(ctx,item,width,ink,muted,background,accent){
      const ops=[],errors=[],warnings=[],w=Math.max(1,width);let cursor=0;
      const text=(value,x,y,size=14,weight=400,color=ink,align='left')=>ops.push({kind:'text',value:String(value),x,y,size,weight,color,align});
      const line=(x1,y1,x2,y2,color='#45494F',thickness=1)=>ops.push({kind:'line',x1,y1,x2,y2,color,thickness});
      const rect=(x,y,rw,rh,color,radius=0)=>ops.push({kind:'rect',x,y,w:rw,h:rh,color,radius});
      const issue=(arr,value)=>{if(!arr.includes(value))arr.push(value);};
      const chart=item.chart;
      if(chart){
        const chartNote=String(chart.note || '').trim(),notePosition=chart.notePosition==='top'?'top':'bottom';
        ctx.font=font(400,12,DISPLAY_FONT);const noteLines=chartNote?splitLines(ctx,chartNote,w):[];
        if(noteLines.some(value=>ctx.measureText(value).width>w+.05))issue(errors,'Примечание графика не помещается по ширине. Сократите длинное слово.');
        function drawChartNote(){if(!noteLines.length)return;noteLines.forEach((value,i)=>text(value,0,cursor+i*16,12,400,muted));cursor+=noteLines.length*16;}
        if(noteLines.length && notePosition==='top'){drawChartNote();cursor+=8;}
        const table=rows(chart.data),head=table[0] || [],allBody=table.slice(1),body=allBody.slice(0,60),series=head.slice(1,9).map((name,index)=>({name:name || 'Ряд '+(index+1),color:hex(chart.colors?.[index],colors[index%colors.length]),width:Number(chart.widths?.[index]) || 2,markers:chart.seriesMarkers?.[index]!==false}));
        if(w<220)issue(errors,'Графику нужна ширина не менее 220 px.');
        if(head.length<2 || head.length>9 || allBody.length<1 || allBody.length>60)issue(errors,'Для графика нужны заголовок таблицы, 1–8 рядов и 1–60 точек.');
        const points=body.map((row,index)=>({label:row[0] || String(index+1),values:series.map((_,j)=>numeric(row[j+1])),percent:series.map((_,j)=>String(row[j+1] || '').trim().endsWith('%'))}));
        const filled=body.flatMap(row=>series.map((_,j)=>String(row[j+1] || '').trim())).filter(Boolean),allPercent=filled.length>0 && filled.every(value=>value.endsWith('%'));if(filled.some(value=>value.endsWith('%')) && !allPercent)issue(warnings,'В графике смешаны значения с % и без него. Подписи без % считаются обычными числами.');
        if(points.some(p=>p.values.some(Number.isNaN)))issue(errors,'Проверьте числа в таблице графика. Пустая ячейка означает пропуск.');
        if(body.some(row=>row.slice(series.length+1).some(Boolean)))issue(errors,'В таблице есть данные без названия ряда.');
        const values=points.flatMap(p=>p.values.filter(Number.isFinite));if(!values.length)issue(errors,'Добавьте хотя бы одно числовое значение графика.');
        let min=values.length?Math.min(...values):0,max=values.length?Math.max(...values):1;
        if(chart.type==='bar'){min=Math.min(0,min);max=Math.max(0,max);}
        if(min===max){const pad=Math.abs(min)*.1 || 1;min-=pad;max+=pad;if(chart.type==='bar'){min=Math.min(0,min);max=Math.max(0,max);}}
        const manualMin=String(chart.min || '').trim()?numeric(chart.min):null,manualMax=String(chart.max || '').trim()?numeric(chart.max):null;
        if(Number.isNaN(manualMin)||Number.isNaN(manualMax))issue(errors,'Границы оси Y должны быть числами.');
        if(manualMin!==null && Number.isFinite(manualMin))min=manualMin;if(manualMax!==null && Number.isFinite(manualMax))max=manualMax;
        if(min>=max){issue(errors,'Минимум оси Y должен быть меньше максимума.');max=min+1;}
        if(values.some(v=>v<min || v>max))issue(errors,'Значения графика выходят за границы оси Y.');
        if(chart.type==='bar' && (min>0 || max<0))issue(errors,'Для столбцов диапазон оси Y должен включать ноль.');
        const h=Math.max(190,Math.min(380,Number(chart.height)||260)),legend=chart.legend || 'bottom',sideLegend=['left','right'].includes(legend),legendW=sideLegend?Math.min(130,w*.28):0;
        ctx.font=font(400,13,DISPLAY_FONT);let legendRows=1,legendUsed=0;const legendCapacity=Math.max(1,w-60);
        if(['top','bottom'].includes(legend))for(const entry of series){const size=ctx.measureText(entry.name).width+22;if(size>legendCapacity)issue(warnings,'Название ряда может не поместиться в легенде.');if(legendUsed && legendUsed+size>legendCapacity){legendRows++;legendUsed=0;}legendUsed+=size;}
        const legendHeight=['top','bottom'].includes(legend)?legendRows*19+8:0,xShown=chart.showX!==false,yShown=chart.showY!==false,xTop=xShown && chart.xAxis==='top',xBottom=xShown && !xTop;
        const yArea=Math.max(48,...[min,max].map(v=>ctx.measureText(fmt(v)+(allPercent?'%':'')).width+12));
        const left=(chart.yAxis==='right'?12:yArea)+(legend==='left'?legendW:0),right=w-(chart.yAxis==='right'?yArea:12)-(legend==='right'?legendW:0),top=cursor+8+(legend==='top'?legendHeight:0)+(yShown && chart.yTitle?18:0)+(xTop?22:0)+(xTop && chart.xTitle?18:0),bottom=cursor+h-8-(legend==='bottom'?legendHeight:0)-(xBottom?22:0)-(xBottom && chart.xTitle?18:0),pw=Math.max(1,right-left),ph=Math.max(1,bottom-top);
        if(pw<100 || ph<80)issue(errors,'Увеличьте размер острова для графика и легенды.');
        const yFor=value=>bottom-(value-min)/(max-min)*ph;
        if(chart.type==='bar' && min<0 && max>0)line(left,yFor(0),right,yFor(0),muted);
        for(let i=0;i<=4;i++){const y=bottom-i*ph/4,value=min+(max-min)*i/4;if(chart.grid!==false)line(left,y,right,y);if(chart.showY!==false)text(fmt(value)+(allPercent?'%':''),chart.yAxis==='right'?right+7:left-7,y-8,13,400,muted,chart.yAxis==='right'?'left':'right');}
        if(chart.showX!==false)line(left,chart.xAxis==='top'?top:bottom,right,chart.xAxis==='top'?top:bottom,muted);
        if(chart.showY!==false)line(chart.yAxis==='right'?right:left,top,chart.yAxis==='right'?right:left,bottom,muted);
        const step=pw/Math.max(1,points.length),xs=points.map((_,i)=>left+step*(i+.5));
        if(xShown){
          ctx.font=font(400,13,DISPLAY_FONT);const labels=points.map((point,i)=>{let label=point.label;while(label.length>1 && ctx.measureText(label).width>pw)label=label.slice(0,-1);if(label!==point.label){while(label.length>1 && ctx.measureText(label+'…').width>pw)label=label.slice(0,-1);label+='…';issue(warnings,'Длинная подпись оси X сокращена.');}const width=ctx.measureText(label).width,x=Math.max(left+width/2,Math.min(right-width/2,xs[i]));return {label,x,width};});
          const selected=[];if(labels.length){selected.push(0);const last=labels.length-1,tail=labels[last];let end=labels[0].x+labels[0].width/2;for(let i=1;i<last;i++){const l=labels[i];if(l.x-l.width/2>=end+6 && l.x+l.width/2+6<=tail.x-tail.width/2){selected.push(i);end=l.x+l.width/2;}}if(last>0 && tail.x-tail.width/2>=end+6)selected.push(last);}
          selected.forEach(i=>text(labels[i].label,labels[i].x,chart.xAxis==='top'?top-21:bottom+6,13,400,muted,'center'));
        }
        if(xShown && chart.xTitle)text(chart.xTitle,(left+right)/2,xTop?top-39:bottom+26,13,400,muted,'center');
        if(yShown && chart.yTitle)text(chart.yTitle,chart.yAxis==='right'?right-2:left+2,cursor+8+(legend==='top'?legendHeight:0),13,400,muted,chart.yAxis==='right'?'right':'left');
        const valueLabelBoxes=[],plotPaths=[],valueLabels=[],plotStart=ops.length,obstacles=[];
        series.forEach((_,j)=>{let previous=null;points.forEach((point,i)=>{const v=point.values[j];if(!Number.isFinite(v)){previous=null;return;}const current={x:xs[i],y:yFor(v)};obstacles.push(current);if(previous && chart.type!=='bar')for(let k=1;k<16;k++){const t=k/16,q=1-t,curve=chart.smooth===true?3*q*t*t+t*t*t:t;obstacles.push({x:previous.x+(current.x-previous.x)*t,y:previous.y+(current.y-previous.y)*curve});}previous=current;});});
        series.forEach((seriesItem,j)=>{
          if(colorContrast(seriesItem.color,background)<3)issue(warnings,'Цвет ряда может быть плохо виден на фоне.');
          let run=[];function flush(){if(run.length>1)plotPaths.push({kind:'path',points:run.slice(),color:seriesItem.color,smooth:chart.smooth===true,width:seriesItem.width});run=[];}
          const validIndices=points.map((p,i)=>Number.isFinite(p.values[j])?i:-1).filter(i=>i>=0),last=validIndices.at(-1);
          points.forEach((p,i)=>{const value=p.values[j];if(!Number.isFinite(value)){flush();return;}const y=yFor(value),x=xs[i];let labelX=x;
            if(chart.type==='bar'){const group=Math.min(step*.8,90),barW=Math.max(1,(group-(series.length-1)*3)/series.length),bx=x-group/2+j*(barW+3),zero=yFor(0);rect(bx,Math.min(y,zero),barW,Math.max(1,Math.abs(zero-y)),seriesItem.color,2);labelX=bx+barW/2;}else run.push({x,y});
            if(chart.type!=='bar' && chart.markers!==false && seriesItem.markers)ops.push({kind:'dot',x,y,r:4,color:seriesItem.color});
            if(chart.labels==='all' || (chart.labels==='last' && i===last)){const label=fmt(value)+(p.percent[j]?'%':'');ctx.font=font(400,13,DISPLAY_FONT);const lw=ctx.measureText(label).width+8,lh=17,candidates=[];for(const dy of [-22,8,-40,26,-58,44,-76,62,-94,80])for(const dx of [0,-lw*.7,lw*.7,-lw*1.4,lw*1.4]){const cx=Math.max(left+lw/2+2,Math.min(right-lw/2-2,labelX+dx)),cy=Math.max(top+2,Math.min(bottom-lh-2,y+dy));const box={left:cx-lw/2,right:cx+lw/2,top:cy,bottom:cy+lh,cx,cy};const collisions=valueLabelBoxes.filter(b=>box.left<b.right+2 && box.right>b.left-2 && box.top<b.bottom+2 && box.bottom>b.top-2).length;const hits=obstacles.filter(pt=>pt.x>=box.left-3 && pt.x<=box.right+3 && pt.y>=box.top-3 && pt.y<=box.bottom+3).length;box.collisions=collisions;box.score=hits*10+Math.abs(cy+lh/2-y)*.04+Math.abs(cx-labelX)*.03;candidates.push(box);}const free=candidates.filter(box=>box.collisions===0);free.sort((a,b)=>a.score-b.score);const best=free[0];if(!best){issue(warnings,'Часть подписей значений скрыта: увеличьте график или выберите меньше меток.');return;}valueLabelBoxes.push(best);valueLabels.push({label,box:best,color:seriesItem.color,anchorX:labelX,anchorY:y});}
          });flush();
        });
        ops.splice(plotStart,0,...plotPaths);
        valueLabels.forEach(({box,color,anchorX,anchorY})=>{const edgeX=Math.max(box.left,Math.min(box.right,anchorX)),edgeY=Math.max(box.top,Math.min(box.bottom,anchorY));if(Math.hypot(edgeX-anchorX,edgeY-anchorY)>14)line(anchorX,anchorY,edgeX,edgeY,color,.8);});
        valueLabels.forEach(({label,box,color})=>{rect(box.left,box.top,box.right-box.left,17,background,3);text(label,box.cx,box.top+2,13,400,color,'center');});
        if(legend!=='none'){
          let lx=legend==='right'?right+(chart.yAxis==='right'?52:12):legend==='left'?0:left,ly=legend==='top'?cursor+4:legend==='bottom'?cursor+h-legendHeight+4:top;
          series.forEach((s,i)=>{ctx.font=font(400,13,DISPLAY_FONT);const tw=ctx.measureText(s.name).width+22;if(!sideLegend && lx>left && lx+tw>right){lx=left;ly+=19;}if(sideLegend && tw>legendW)issue(warnings,'Название ряда может не поместиться в боковой легенде.');if(sideLegend && ly+14>bottom)issue(warnings,'Легенда может не поместиться по высоте.');rect(lx,ly+3,8,8,s.color,4);text(s.name,lx+13,ly,13,400,muted);if(sideLegend)ly+=20;else lx+=tw;});
        }
        cursor+=h;
        if(noteLines.length && notePosition==='bottom'){cursor+=8;drawChartNote();}
      }
      const metrics=item.metrics;
      if(metrics){
        if(cursor)cursor+=10;const list=rows(metrics.data);if(list.length>24)issue(errors,'В блоке может быть не более 24 показателей.');if(!list.length)issue(errors,'Добавьте показатели в таблицу.');
        const cols=Math.max(1,Math.min(6,Number(metrics.columns)||3)),gap=8,cw=(w-(cols-1)*gap)/cols;
        for(let start=0;start<Math.min(24,list.length);start+=cols){
          const cells=list.slice(start,start+cols).map((row,offset)=>{ctx.font=font(400,16,DISPLAY_FONT);const title=splitLines(ctx,row[0] || '',Math.max(1,cw-8));ctx.font=font(700,20,DISPLAY_FONT);const value=splitLines(ctx,row[1] || '',Math.max(1,cw-8));ctx.font=font(400,12,DISPLAY_FONT);const notes=row[2]?splitLines(ctx,row[2],Math.max(1,cw-8)):[];if(title.length>2 || value.length>1)issue(errors,'Показатель не помещается: сократите текст или уменьшите число колонок.');if(notes.length>1)issue(errors,'Пояснение показателя не помещается: сократите текст или уменьшите число колонок.');return {title:title.slice(0,2),value:value[0] || '',notes,offset,index:start+offset};});
          const rowHeight=Math.max(...cells.map(cell=>Math.max(1,cell.title.length)*19+3+24+(cell.notes.length?18:0)))+10;
          cells.forEach(cell=>{const x=cell.offset*(cw+gap),valueY=cursor+Math.max(1,cell.title.length)*19+3;cell.title.forEach((v,j)=>text(v,x,cursor+j*19,16,400,ink));const valueInk=hex(metrics.colors?.[cell.index],ink);if(metrics.colors?.[cell.index] && colorContrast(valueInk,background)<4.5)issue(warnings,'Цвет показателя может быть плохо виден на фоне.');text(cell.value,x,valueY,20,700,valueInk);if(cell.notes.length)text(cell.notes[0],x,valueY+25,12,400,muted);if(metrics.dividers!==false && cell.offset>0)line(x-gap/2,cursor,x-gap/2,cursor+rowHeight-10);});cursor+=rowHeight;
        }
      }
      const kpi=item.kpi;
      if(kpi){
        if(cursor)cursor+=10;
        const y=cursor,gap=12,hasComparison=!!(kpi.previous || kpi.period),rightWidth=Math.min(180,Math.max(58,w*.4)),leftWidth=Math.max(1,w-rightWidth-gap);
        let size=46;const value=String(kpi.value || ''),unit=String(kpi.unit || ''),unitGap=unit==='%'?0:6,valueLimit=w;let valueWidth=0,unitWidth=0,unitSize=0;
        function measureValue(){unitSize=unit==='%'?size:Math.min(22,size);ctx.font=font(700,size,DISPLAY_FONT);valueWidth=ctx.measureText(value).width;ctx.font=font(700,unitSize,DISPLAY_FONT);unitWidth=unit?ctx.measureText(unit).width:0;}
        measureValue();while(size>20 && valueWidth+(unit?unitGap+unitWidth:0)>valueLimit){size--;measureValue();}
        if(valueWidth+(unit?unitGap+unitWidth:0)>valueLimit)issue(errors,'Значение KPI не помещается по ширине.');
        text(value,0,y,size,700,ink);if(unit)text(unit,valueWidth+unitGap,y+size-unitSize,unitSize,700,ink);
        const rowY=y+size+10;let leftEnd=rowY,rightEnd=rowY;
        if(kpi.delta){const color=kpi.sentiment==='positive'?'#AEFF65':kpi.sentiment==='negative'?'#FA0F55':'#8E86F9',arrow=kpi.trend==='up'?'↑ ':kpi.trend==='down'?'↓ ':'';ctx.font=font(700,12,DISPLAY_FONT);const label=arrow+kpi.delta,rw=Math.ceil(ctx.measureText(label).width)+16,limit=hasComparison?leftWidth:w;if(rw>limit)issue(errors,'Изменение KPI не помещается по ширине.');rect(0,rowY,Math.min(limit,rw),22,color,5);ctx.save();ctx.textBaseline='top';ctx.font=font(700,12,DISPLAY_FONT);const metrics=ctx.measureText(label),asc=metrics.actualBoundingBoxAscent,desc=metrics.actualBoundingBoxDescent;ctx.restore();const glyphOffset=Number.isFinite(asc) && Number.isFinite(desc) && asc+desc>0?(desc-asc)/2:6;text(label,8,rowY+11-glyphOffset,12,700,kpi.sentiment==='negative'?'#ffffff':'#101214');leftEnd=rowY+22;}
        if(kpi.previous){ctx.font=font(400,13,DISPLAY_FONT);const lines=splitLines(ctx,kpi.previous,rightWidth);if(lines.some(line=>ctx.measureText(line).width>rightWidth+.05))issue(errors,'Предыдущее значение KPI не помещается по ширине.');lines.forEach((line,i)=>text(line,w,rightEnd+i*17,13,400,ink,'right'));rightEnd+=lines.length*17;}
        if(kpi.period){ctx.font=font(400,12,DISPLAY_FONT);const lines=splitLines(ctx,kpi.period,rightWidth);if(lines.some(line=>ctx.measureText(line).width>rightWidth+.05))issue(errors,'Период KPI не помещается по ширине.');lines.forEach((line,i)=>text(line,w,rightEnd+i*16,12,400,muted,'right'));rightEnd+=lines.length*16;}
        cursor=Math.max(leftEnd,rightEnd,rowY);
      }
      return {width:w,height:cursor,ops,errors,warnings};
    }
    function draw(ctx,layout,x,y){ctx.save();ctx.translate(x,y);ctx.textBaseline='top';for(const op of layout.ops){ctx.save();if(op.kind==='text'){ctx.font=font(op.weight,op.size,DISPLAY_FONT);ctx.fillStyle=op.color;ctx.textAlign=op.align;ctx.fillText(op.value,op.x,op.y);}else if(op.kind==='line'){ctx.beginPath();ctx.moveTo(op.x1,op.y1);ctx.lineTo(op.x2,op.y2);ctx.strokeStyle=op.color;ctx.lineWidth=op.thickness;ctx.stroke();}else if(op.kind==='rect'){roundRect(ctx,op.x,op.y,op.w,op.h,op.radius,op.color);}else if(op.kind==='dot'){ctx.beginPath();ctx.arc(op.x,op.y,op.r,0,Math.PI*2);ctx.fillStyle=op.color;ctx.fill();}else if(op.kind==='path'){ctx.beginPath();ctx.moveTo(op.points[0].x,op.points[0].y);for(let i=1;i<op.points.length;i++){const a=op.points[i-1],b=op.points[i];if(op.smooth){const mid=(a.x+b.x)/2;ctx.bezierCurveTo(mid,a.y,mid,b.y,b.x,b.y);}else ctx.lineTo(b.x,b.y);}ctx.strokeStyle=op.color;ctx.lineWidth=op.width;ctx.stroke();}ctx.restore();}ctx.restore();}
    return {measure,draw,numeric,rows};
  }
  const analyticsVisuals=createAnalyticsVisuals();

  function draw(canvas, documentValue, opts={}) {
    const scale=opts.scale || 1; canvas.width=WIDTH*scale; canvas.height=HEIGHT*scale;
    const cover=documentValue.template==='cover';
    const ctx=canvas.getContext('2d'); ctx.scale(scale,scale); ctx.fillStyle=cover?'#AEFF65':'#0c0e10'; ctx.fillRect(0,0,WIDTH,HEIGHT);
    const bad=[], hit=[],pageLinks=[],warnings=[];
    const issue=(id,label,entityId='',kind='') => {if (!bad.some(v=>v.id===id && v.label===label && v.entityId===entityId)) bad.push({id,label,entityId,kind});};
    ctx.textBaseline='top'; ctx.textAlign='left';

    const parts=sectionParts(documentValue),section=[];
    ctx.font=font(documentValue.sectionWeight,21,DISPLAY_FONT,700);
    if(parts.section)splitLines(ctx,parts.section,165).forEach(line=>section.push({line,sub:false}));
    ctx.font=font(documentValue.subsystemWeight ?? documentValue.sectionWeight,16,DISPLAY_FONT,400);
    if(parts.subsystem)splitLines(ctx,parts.subsystem,165).forEach(line=>section.push({line,sub:true}));
    if (section.length>2) issue('section','Левый заголовок не помещается');
    section.slice(0,2).forEach((entry,i)=>{
      ctx.font=entry.sub?font(documentValue.subsystemWeight ?? documentValue.sectionWeight,16,DISPLAY_FONT,400):font(documentValue.sectionWeight,21,DISPLAY_FONT,700);
      ctx.fillStyle=cover?'#111315':entry.sub?'#b9bdc4':'#ffffff';ctx.fillText(entry.line,MARGIN+4,35+i*22);
    });
    if(cover) {
      hit.push({id:'section',x:MARGIN,y:30,w:169,h:55});
      ctx.font=font(documentValue.titleWeight,62,TEXT_FONT,700);
      const coverLines=splitLines(ctx,documentValue.title,WIDTH-MARGIN*2-24);
      if(coverLines.length>3)issue('title','Заголовок титульного слайда не помещается');
      const titleLines=coverLines.slice(0,3),hasSubtitle=!!String(documentValue.coverSubtitle || '').trim(),hasSpeakers=!!String(documentValue.coverSpeakers || '').trim(),hasDate=!!String(documentValue.coverDate || '').trim();
      ctx.font=font(documentValue.coverSubtitleWeight,25,DISPLAY_FONT);
      const subtitleLines=hasSubtitle?splitLines(ctx,documentValue.coverSubtitle,WIDTH-MARGIN*2):[];
      if(subtitleLines.length>2)issue('coverSubtitle','Подзаголовок титульного слайда не помещается. Сократите текст.');
      // The title bars are 70 high with a 74px line step; the subtitle starts
      // 20px below the final step and its last line occupies 25px.
      const titleHeight=titleLines.length*74-4;
      const blockHeight=hasSubtitle?titleLines.length*74+20+(Math.min(subtitleLines.length,2)-1)*30+25:titleHeight;
      const people=[{name:documentValue.coverSpeakers || '',description:documentValue.coverSpeakerDescription || '',avatar:documentValue.coverAvatar || ''},...(documentValue.coverExtraSpeakers || [])].filter(person=>person.name.trim() || person.description.trim() || person.avatar);
      const speakerRows=Math.max(1,Math.ceil(people.length/3)),speakerTop=HEIGHT-190-(speakerRows-1)*110;
      let lowerBound=HEIGHT-MARGIN;
      if(people.length)lowerBound=Math.min(lowerBound,speakerTop-GAP);
      if(hasDate)lowerBound=Math.min(lowerBound,HEIGHT-55-GAP);
      const maxY=lowerBound-blockHeight;
      if(maxY<116)issue('title','Заголовок и подзаголовок не помещаются над нижними полями. Сократите текст или список спикеров.');
      const percent=effectiveCoverPosition(documentValue);
      const titleY=116+Math.max(0,maxY-116)*percent/100;
      let yy=titleY;
      ctx.font=font(documentValue.titleWeight,62,TEXT_FONT,700);
      coverLines.slice(0,3).forEach(line=>{
        const w=Math.min(WIDTH-MARGIN*2,ctx.measureText(line).width+24);
        ctx.fillStyle='#0c0e10';ctx.fillRect(MARGIN,yy,w,70);ctx.fillStyle='#ffffff';ctx.fillText(line,MARGIN+12,yy+3);yy+=74;
      });
      hit.push({id:'title',x:MARGIN,y:titleY,w:WIDTH-MARGIN*2,h:Math.max(70,titleLines.length*74)});
      if(hasSubtitle) {
        ctx.font=font(documentValue.coverSubtitleWeight,25,DISPLAY_FONT);
        ctx.fillStyle='#111315';subtitleLines.slice(0,2).forEach((line,i)=>ctx.fillText(line,MARGIN,yy+20+i*30));
        hit.push({id:'coverSubtitle',x:MARGIN,y:yy+14,w:WIDTH-MARGIN*2,h:65});
      }
      const cols=people.length>1?Math.min(3,people.length):1,slotWidth=people.length>1?(WIDTH-MARGIN*2)/cols:580,avatarSize=people.length>1?64:88,avatarGap=16;
      people.forEach((person,index)=>{
        const x=MARGIN+(index%cols)*slotWidth,y=speakerTop+Math.floor(index/cols)*110,avatar=person.avatar?loadedImage(person.avatar):null;
        if(avatar?.failed)issue('coverSpeakers','Не удалось открыть аватар спикера. Загрузите изображение заново.');
        if(avatar?.ready){const image=avatar.img,side=Math.min(image.width,image.height),sx=(image.width-side)/2,sy=(image.height-side)/2;ctx.save();ctx.beginPath();ctx.arc(x+avatarSize/2,y+avatarSize/2,avatarSize/2,0,Math.PI*2);ctx.clip();ctx.drawImage(image,sx,sy,side,side,x,y,avatarSize,avatarSize);ctx.restore();}
        const tx=x+(person.avatar?avatarSize+avatarGap:0),tw=slotWidth-(tx-x)-12;
        ctx.font=font(documentValue.coverSpeakersWeight,22,DISPLAY_FONT,700);const names=splitLines(ctx,person.name || '',tw);
        ctx.font=font(400,16,DISPLAY_FONT);const descriptions=splitLines(ctx,person.description || '',tw);
        const maxNameLines=people.length===1 && !person.description?5:2;
        if(names.length>maxNameLines || descriptions.length>3 || (maxNameLines===2 && names.length*26+descriptions.length*19>100))issue('coverSpeakers','Имя или описание спикера не помещается. Сократите текст.');
        ctx.fillStyle='#111315';ctx.font=font(documentValue.coverSpeakersWeight,22,DISPLAY_FONT,700);names.slice(0,maxNameLines).forEach((line,i)=>ctx.fillText(line,tx,y+i*26));
        ctx.font=font(400,16,DISPLAY_FONT);descriptions.slice(0,3).forEach((line,i)=>ctx.fillText(line,tx,y+names.length*26+i*19));
      });
      if(people.length)hit.push({id:'coverSpeakers',x:MARGIN,y:speakerTop-5,w:WIDTH-MARGIN*2,h:speakerRows*110});
      ctx.font=font(documentValue.coverDateWeight,20,DISPLAY_FONT);ctx.textAlign='right';
      if(hasDate && ctx.measureText(documentValue.coverDate).width>250)issue('coverDate','Дата не помещается');
      ctx.fillStyle='#111315';ctx.fillText(documentValue.coverDate || '',WIDTH-MARGIN,HEIGHT-55);ctx.textAlign='left';
      if(hasDate)hit.push({id:'coverDate',x:WIDTH-MARGIN-250,y:HEIGHT-60,w:250,h:28});
      if(opts.select && selected){const box=[...hit].reverse().find(e=>e.id===selected);if(box){ctx.strokeStyle='#4b8aff';ctx.lineWidth=3;ctx.strokeRect(box.x-2,box.y-2,box.w+4,box.h+4);}}
      return {hits:hit,problems:bad,links:pageLinks,warnings};
    }
    ctx.font=font(documentValue.titleWeight,40,TEXT_FONT,700);
    const maxTitle=WIDTH-MARGIN*2-178, title=splitLines(ctx,documentValue.title,maxTitle-14);
    if (title.length>1) issue('title','Заголовок не помещается в одну строку');
    const first=title[0] || '', titleWidth=Math.min(maxTitle,Math.max(14,ctx.measureText(first).width+14));
    ctx.fillStyle='#AEFF65';ctx.fillRect(MARGIN+174,32,titleWidth,48);
    ctx.save();ctx.beginPath();ctx.rect(MARGIN+174,32,titleWidth,48);ctx.clip();ctx.fillStyle='#0b0d0e';ctx.fillText(first,MARGIN+181,35);ctx.restore();
    hit.push({id:'section',x:MARGIN,y:30,w:169,h:55},{id:'title',x:MARGIN+174,y:32,w:maxTitle,h:48});

    function wrapRuns(segments,maxWidth,size) {
      const lines=[[]]; let x=0;
      function newline(){lines.push([]);x=0;}
      function append(text,segment) {
        if (!text) return;
        ctx.font=font(segment.weight,size,DISPLAY_FONT,segment.defaultWeight || 400);
        let chunk='';
        for (const ch of text) {
          const next=chunk+ch, width=ctx.measureText(next).width;
          if (chunk && x+width>maxWidth) {
            const widthBefore=ctx.measureText(chunk).width;
            lines[lines.length-1].push({text:chunk,x,weight:segment.weight,color:segment.color,defaultWeight:segment.defaultWeight});x+=widthBefore;newline();chunk=ch;
          } else chunk=next;
        }
        if (chunk) { lines[lines.length-1].push({text:chunk,x,weight:segment.weight,color:segment.color,defaultWeight:segment.defaultWeight});x+=ctx.measureText(chunk).width; }
      }
      for (const segment of segments) {
        ctx.font=font(segment.weight,size,DISPLAY_FONT,segment.defaultWeight || 400);
        const tokens=relaxBoundGroups(ctx,String(segment.text || '').replace(/\r/g,''),maxWidth).match(/\n|[^\s\u00a0]+(?:\u00a0[^\s\u00a0]+)*|[^\S\n\u00a0]+/gu) || [];
        for (const token of tokens) {
          if (token === '\n') {newline();continue;}
          const space=/^[^\S\n\u00a0]+$/u.test(token);
          if (space && x===0) continue;
          ctx.font=font(segment.weight,size,DISPLAY_FONT,segment.defaultWeight || 400);
          if (x && x+ctx.measureText(token).width>maxWidth) {newline();if(space)continue;}
          append(token,segment);
        }
      }
      return lines;
    }
    function resolveTableLink(link,theme){const issueKey=actualLinkType(link)==='jira'?jiraIssueKey(link.url,window.location.origin):'',key=link.jiraSync===true && link.statusVisible!==false?issueKey:'',synced=key?jiraStatuses.get(key):null,iconUrl=link.jiraIcon==='issue'?(safeIssueIcon(link.jiraTypeIcon || '') || issueTypeIcon(issueKey)):'',icon=iconUrl?loadedImage(iconUrl):null;return {...link,issueIconImage:icon?.ready?icon.img:null,...(synced?{status:synced.name}:{}),...(synced?.color?{statusColorMode:'explicit',statusColor:synced.color}:{}),resolvedStatusColor:themes.resolveColor({theme,property:'accent',fallback:'#2559F6'}).color};}
    function measureTable(item,table,available,isChild,theme,background) {
      if (!table || !table.rows.length) return {height:0,ops:[]};
      const tableInk=themes.resolveColor({theme,property:'text',fallback:'#ffffff',background}),sectionInk=themes.resolveColor({theme,property:'accent',fallback:'#AEFF65',background});
      if(tableInk.warning && table.rows.some(row=>row.kind==='item'))warnings.push({id:item.id,label:'Цвет текста таблицы может быть плохо виден на фоне'});
      if(sectionInk.warning && table.rows.some(row=>row.kind==='section'))warnings.push({id:item.id,label:'Цвет раздела таблицы может быть плохо виден на фоне'});
      if(table.gridColumns){
        const cols=table.gridColumns,gap=8,cellPad=6,usable=Math.max(1,available-gap*(cols.length-1)),weights=cols.map((col,i)=>tableColumnWidth(cols,i)),total=weights.reduce((a,b)=>a+b,0),widths=weights.map(value=>usable*value/total),offsets=widths.map((_,i)=>widths.slice(0,i).reduce((a,b)=>a+b,0)+gap*i),size=isChild?14:15,lineHeight=18,ops=[];let y=0,rowIndex=0;
        const tableBg=validColor(background,'#0c0e10'),contrast=badgeInk(tableBg),blend=ratio=>'#'+[1,3,5].map(i=>Math.round(parseInt(tableBg.slice(i,i+2),16)*(1-ratio)+parseInt(contrast.slice(i,i+2),16)*ratio).toString(16).padStart(2,'0')).join(''),stripe=blend(.08),headerBg=blend(.12),border=blend(.25);
        const rect=(x,y,w,h,color)=>ops.push({kind:'table-rect',x,y,w,h,color});
        if(widths.some(cw=>cw<24))issue(item.id,'Таблица «'+(item.title || 'остров')+'»: столбцы не помещаются. Уменьшите число столбцов или расширьте колонку.');
        function cells(values,header,row){
          const parts=cols.map((col,i)=>{
            const cw=Math.max(1,widths[i]-cellPad*2),source=tableColumnSource(col,i),setting=header?{}:(row?.cellSettings?.[source] || {}),key=setting.jiraSync?jiraIssueKey(setting.url,window.location.origin):'',synced=key?jiraStatuses.get(key):null,baseValue=String(values[header?i:source] || ''),extra=String(setting.accent || ''),status=synced?.name || '',statusBadge=!!status && ['jira','neutral'].includes(setting.statusStyle),value=[baseValue,extra,statusBadge?'':status].filter(Boolean).join(' · '),badge=!header && col.type==='badge' && !!value.trim(),pad=badge?6:0;
            let url='';if(!header && setting.url){try{url=linkVisuals.safeUrl(setting.url);}catch(error){issue(item.id,'Проверьте адрес ссылки в таблице: '+error.message);}}if(!header && setting.jiraSync && !key)issue(item.id,'Для статуса укажите ссылку на задачу Jira этого сервера.');
            ctx.font=font(header?700:400,badge?11:size,DISPLAY_FONT);const lines=value?splitLines(ctx,value,Math.max(1,cw-pad*2)):[];if(lines.some(line=>ctx.measureText(line).width>cw-pad*2+.05))issue(item.id,'Таблица «'+(item.title || 'остров')+'»: текст не помещается в столбец. Сократите длинное слово.');
            const highlight=source===1 && !header && !badge && row?.highlight?themes.resolveColor({explicit:row.highlightColor,mode:row.highlightColorMode,theme,property:'accent',fallback:'#AEFF65',background}).color:null;
            const badgeTextInk=badgeInk((statusBadge?'':synced?.color) || setting.color || col.color),parts=[],ranges=!header && Array.isArray(setting.inlineHighlights)?setting.inlineHighlights:[];if(ranges.length){const original=source===1 && row?.highlight?String(row.text || ''):baseValue;let cursor=0;for(const range of ranges){if(range.start<cursor || range.end>original.length || range.end<=range.start)continue;if(range.start>cursor)parts.push({text:original.slice(cursor,range.start),weight:400,color:badge?badgeTextInk:tableInk.color});parts.push({text:original.slice(range.start,range.end),weight:700,color:badge?badgeTextInk:sectionInk.color});cursor=range.end;}if(cursor<original.length)parts.push({text:original.slice(cursor),weight:400,color:badge?badgeTextInk:tableInk.color});if(source===1 && row?.highlight)parts.push({text:(original?' ':'')+row.highlight,weight:row.highlightWeight,color:badge?badgeTextInk:highlight || tableInk.color,defaultWeight:700});}else if(highlight){parts.push({text:row.text,weight:row.textWeight,color:tableInk.color},{text:(row.text?' ':'')+row.highlight,weight:row.highlightWeight,color:highlight,defaultWeight:700});}else parts.push({text:baseValue,weight:400,color:col.type==='link'?'#6A9CFC':tableInk.color});
            if(extra)parts.push({text:(baseValue?' · ':'')+extra,weight:700,color:badge?badgeTextInk:sectionInk.color});if(status && !statusBadge)parts.push({text:(baseValue || extra?' · ':'')+status,weight:400,color:badge?badgeTextInk:tableInk.color});
            const runs=!header && (ranges.length || (!badge && (highlight || extra)))?wrapRuns(parts,Math.max(1,cw-pad*2),badge?11:size):null;ctx.font=font(400,12,DISPLAY_FONT);const noteLines=!header && setting.note?splitLines(ctx,setting.note,cw):[];if(noteLines.some(line=>ctx.measureText(line).width>cw+.05))issue(item.id,'Примечание в таблице не помещается. Сократите длинное слово.');
            const linkPalette={surface:theme.palette?.islandBg || '#101216',text:tableInk.color,muted:tableInk.color,accent:theme.palette?.accent || '#6a9cfc'},makeLinks=position=>{const values=(setting.links || []).filter(link=>linkPosition(link)===position).map(link=>resolveTableLink(link,theme));const layout=linkVisuals.measureLinks(ctx,values,cw,{layout:setting.linksLayout || 'vertical',grouped:setting.linksGroup==='grouped',badgeRow:position!=='content',ownerBackground:background,palette:linkPalette});for(const problem of layout.issues){if(problem.severity==='warning')warnings.push({id:item.id,label:problem.message});else issue(item.id,'Ячейка таблицы: '+problem.message);}return layout;},topLinks=header?null:makeLinks('top'),contentLinks=header?null:makeLinks('content'),bottomLinks=header?null:makeLinks('bottom');
            ctx.font=font(400,11,DISPLAY_FONT);const statusLines=statusBadge?splitLines(ctx,status,Math.max(1,cw-12)):[],statusHeight=statusLines.length?Math.max(20,statusLines.length*14+6):0,statusWidth=statusLines.length?Math.min(cw,Math.max(...statusLines.map(line=>ctx.measureText(line).width),0)+12):0;const hasFollowing=!!(statusHeight || noteLines.length || topLinks?.height || contentLinks?.height || bottomLinks?.height),mainHeight=!value && hasFollowing?0:Math.max(1,(runs || lines).length)*lineHeight+(badge?4:0),last=(runs || lines).at(-1);ctx.font=font(400,badge?11:size,DISPLAY_FONT);const lastWidth=runs?(last || []).reduce((n,run)=>Math.max(n,run.x+ctx.measureText(run.text).width),0):ctx.measureText(last || '').width;const mainWidth=badge?(runs?Math.max(...runs.map(line=>line.reduce((n,run)=>{ctx.font=font(run.weight,11,DISPLAY_FONT);return Math.max(n,run.x+ctx.measureText(run.text).width);},0)),0):Math.max(...lines.map(line=>ctx.measureText(line).width),0))+12:lastWidth,statusX=mainWidth+8,statusInline=!!statusHeight && statusLines.length===1 && !!value && statusX+statusWidth<=cw;return {value,lines:runs || lines,badge,pad,col,runs,url,color:(statusBadge?'':synced?.color) || setting.color || col.color,noteLines,mainHeight,statusLines,statusHeight,statusWidth,statusInline,statusX,topLinks,contentLinks,bottomLinks,statusColor:setting.statusStyle==='neutral'?'#34373C':(synced?.color || '#2559F6')};
          });
          const gapFor=layout=>layout?.height?layout.height+4:0,baseHeight=p=>Math.max(p.mainHeight,p.statusInline?(p.lines.length-1)*lineHeight+p.statusHeight:0)+(p.statusHeight && !p.statusInline?(p.mainHeight?4:0)+p.statusHeight:0);
          const height=Math.max(1,...parts.map(p=>gapFor(p.topLinks)+baseHeight(p)+gapFor(p.contentLinks)+(p.noteLines.length?4+p.noteLines.length*16:0)+gapFor(p.bottomLinks)))+cellPad*2;
          if(header || rowIndex%2===1)rect(0,y,available,height,header?headerBg:stripe);
          if(y>0)rect(0,y,available,1,border);
          for(let i=1;i<cols.length;i++)rect(offsets[i]-gap/2,y,1,height,border);
          if(!header)rowIndex++;
          parts.forEach((p,i)=>{const x=offsets[i]+cellPad,cw=Math.max(1,widths[i]-cellPad*2),contentY=y+cellPad,topY=contentY+gapFor(p.topLinks);if(p.topLinks?.height)ops.push({kind:'cell-links',x,y:contentY,layout:p.topLinks});if(p.badge){ctx.font=font(400,11,DISPLAY_FONT);const bw=Math.min(cw,(p.runs?Math.max(...p.lines.map(line=>line.reduce((n,run)=>{ctx.font=font(run.weight,11,DISPLAY_FONT);return Math.max(n,run.x+ctx.measureText(run.text).width);},0)),0):Math.max(...p.lines.map(line=>ctx.measureText(line).width),0))+12);ops.push({kind:'badge',x,y:topY,w:bw,h:Math.max(20,p.mainHeight),color:p.color});}if(p.url)ops.push({kind:'link',x,y:contentY,w:cw,h:height-cellPad*2,url:p.url,label:p.value || p.url});p.lines.forEach((line,j)=>{if(p.runs){line.forEach(run=>ops.push({text:run.text,x:x+p.pad+run.x,y:topY+j*lineHeight+(p.badge?3:0),size:p.badge?11:size,weight:run.weight,color:run.color,fallback:run.defaultWeight}));return;}ops.push({text:line,x:x+p.pad,y:topY+j*lineHeight+(p.badge?3:0),size:p.badge?11:size,weight:header?700:400,color:p.badge?badgeInk(p.color):header?sectionInk.color:(p.col.type==='link'?'#6A9CFC':tableInk.color)});});if(p.statusHeight){const sw=p.statusWidth,sx=x+(p.statusInline?p.statusX:0),sy=topY+(p.statusInline?(p.lines.length-1)*lineHeight:p.mainHeight+(p.mainHeight?4:0));ops.push({kind:'badge',x:sx,y:sy,w:sw,h:p.statusHeight,color:p.statusColor});p.statusLines.forEach((text,j)=>ops.push({text,x:sx+6,y:sy+3+j*14,size:11,weight:400,color:badgeInk(p.statusColor)}));}let cursor=topY+baseHeight(p);if(p.contentLinks?.height){cursor+=4;ops.push({kind:'cell-links',x,y:cursor,layout:p.contentLinks});cursor+=p.contentLinks.height;}if(p.noteLines.length){cursor+=4;p.noteLines.forEach((text,j)=>ops.push({text,x,y:cursor+j*16,size:12,weight:400,color:mutedInk(tableInk.color,background)}));cursor+=p.noteLines.length*16;}if(p.bottomLinks?.height){cursor+=4;ops.push({kind:'cell-links',x,y:cursor,layout:p.bottomLinks});}});y+=height;
        }
        if(cols.some(col=>col.title.trim()))cells(cols.map(col=>col.title),true);
        for(const row of table.rows){if(row.kind==='section'){ctx.font=font(row.weight,size,DISPLAY_FONT,700);const lines=splitLines(ctx,row.text,Math.max(1,available-cellPad*2)),height=Math.max(1,lines.length)*lineHeight+cellPad*2;rect(0,y,available,height,headerBg);if(y>0)rect(0,y,available,1,border);lines.forEach((text,i)=>ops.push({text,x:cellPad,y:y+cellPad+i*lineHeight,size,weight:row.weight,color:sectionInk.color,fallback:700}));y+=height;}else cells([row.number,[row.text,row.highlight].filter(Boolean).join(' '),...(row.extraCells || [])],false,row);}
        return {height:y,ops};
      }
      const pairCount=table.layout === 'double' ? 2 : 1, pairGap=12, pairWidth=(available-(pairCount-1)*pairGap)/pairCount;
      const size=isChild?14:15,lineHeight=18,ops=[];let y=0,index=0;
      const byPair=Array.from({length:pairCount},()=>[]);let run=[];
      function collectRun(){const left=pairCount===2?Math.ceil(run.length/2):run.length;byPair[0].push(...run.slice(0,left));if(pairCount===2)byPair[1].push(...run.slice(left));run=[];}
      for(const row of table.rows){if(row.kind==='section')collectRun();else run.push(row);}collectRun();
      const numberWidths=byPair.map(rows=>{
        const measured=rows.reduce((max,row)=>{ctx.font=font(row.numberWeight,size,DISPLAY_FONT);return Math.max(max,...String(row.number || '').replace(/\r/g,'').split('\n').map(line=>ctx.measureText(line.trim().replace(/\s+/g,' ')).width));},0);
        return measured?Math.max(1,Math.min(measured,pairWidth*.35,Math.max(1,pairWidth-45))):0;
      });
      if (pairWidth<85 || numberWidths.some(width=>pairWidth-width-(width?10:0)<35)) issue(item.id,'Таблица «'+(item.title || 'остров')+'» не помещается по ширине');
      function point(row,x,pair) {
        const numberWidth=numberWidths[pair],gap=numberWidth?10:0,textWidth=Math.max(1,pairWidth-numberWidth-gap);
        ctx.font=font(row.numberWeight,size,DISPLAY_FONT);const numbers=splitLines(ctx,row.number,numberWidth);
        const textSegments=[{text:row.text,weight:row.textWeight,color:tableInk.color}];
        if (row.highlight){const color=themes.resolveColor({explicit:row.highlightColor,mode:row.highlightColorMode,theme,property:'accent',fallback:'#AEFF65',background});if(color.warning)warnings.push({id:item.id,label:'Цвет выделения строки может быть плохо виден на фоне'});textSegments.push({text:(row.text ? ' ' : '')+row.highlight,weight:row.highlightWeight,color:color.color,defaultWeight:700});}
        const lines=wrapRuns(textSegments,textWidth,size);
        return {row,x,numbers,lines,numberWidth,gap,height:Math.max(numbers.length,lines.length,1)*lineHeight+3};
      }
      while (index<table.rows.length) {
        const row=table.rows[index];
        if (row.kind === 'section') {
          ctx.font=font(row.weight,size,DISPLAY_FONT,700);const lines=splitLines(ctx,row.text,available);
          lines.forEach((text,i)=>ops.push({text,x:0,y:y+i*lineHeight,size,weight:row.weight,color:sectionInk.color,fallback:700}));
          y+=Math.max(1,lines.length)*lineHeight+3;index++;continue;
        }
        const items=[];while(index<table.rows.length && table.rows[index].kind === 'item') items.push(table.rows[index++]);
        const leftCount=pairCount===2 ? Math.ceil(items.length/2) : items.length;
        const rightCount=pairCount===2 ? items.length-leftCount : 0;
        for(let i=0;i<Math.max(leftCount,rightCount);i++) {
          const rowPoints=[];
          if(i<leftCount)rowPoints.push(point(items[i],0,0));
          if(i<rightCount)rowPoints.push(point(items[leftCount+i],pairWidth+pairGap,1));
          const rowHeight=Math.max(...rowPoints.map(p=>p.height));
          for(const p of rowPoints) {
            p.numbers.forEach((text,line)=>ops.push({text,x:p.x,y:y+line*lineHeight,size,weight:p.row.numberWeight,color:tableInk.color}));
            p.lines.forEach((runs,line)=>runs.forEach(run=>ops.push({text:run.text,x:p.x+p.numberWidth+p.gap+run.x,y:y+line*lineHeight,size,weight:run.weight,color:run.color,fallback:run.defaultWeight})));
          }
          y+=rowHeight;
        }
      }
      return {height:y,ops};
    }
    function measureTables(item,available,isChild,theme,background) {
      const tables=item.tables || (item.table?[item.table]:[]),result={height:0,ops:[]};
      for(const table of tables){const next=measureTable(item,table,available,isChild,theme,background);if(!next.height)continue;if(result.height)result.height+=8;result.ops.push(...next.ops.map(op=>({...op,y:op.y+result.height})));result.height+=next.height;}
      return result;
    }
    const slideLinks=new Map();
    function collectSlideLinks(list){for(const node of list){for(const link of node.links || [])slideLinks.set(link.id,link);if(node.type==='group')collectSlideLinks(node.children || []);}}
    documentValue.columns.forEach(collectSlideLinks);
    function themedBadges(item,theme){return (item.badges || []).map(value=>({...value,color:themes.resolveColor({explicit:value.color,mode:value.colorMode,theme,property:'accent',fallback:'#2559F6'}).color}));}
    function measureBlock(item,w,isChild=false,parentTheme=null,parentBackground='#0c0e10') {
      const pad=isChild?12:15,available=Math.max(1,w-pad*2),img=item.image?loadedImage(item.image):null;
      if(img && (!img.ready || img.failed))issue(item.id,img.failed?'Не удалось открыть изображение «'+item.title+'»':'Изображение загружается');
      const backgroundImage=!!img && ['cover','contain'].includes(item.imageMode),inlineImage=!!img && !backgroundImage;
      const theme=themes.resolveElementTheme(parentTheme,item);for(const error of theme.issues)issue(item.id,error.message);
      const background=item.type==='accent'?themes.resolveColor({explicit:item.color,mode:item.colorMode,theme,property:'accent',fallback:'#AEFF65'}).color:item.type==='text'?parentBackground:themes.resolveColor({explicit:item.backgroundColor,mode:item.backgroundColorMode,theme,property:'islandBg',fallback:isChild?'#0c0e10':'#1d1f23'}).color;
      const bodyInk=item.type==='accent'?null:themes.resolveColor({theme,property:'text',fallback:'#ffffff',background}),bodyColor=bodyInk?.color || badgeInk(background);
      if(bodyInk?.warning && item.body)warnings.push({id:item.id,label:'Цвет описания может быть плохо виден на фоне'});
      const title=themes.resolveColor({explicit:item.titleColor,mode:item.titleColorMode,theme,property:'text',fallback:bodyColor,background});if(title.warning)warnings.push({id:item.id,label:'Цвет заголовка может быть плохо виден на фоне'});
      const contentSurface=theme.palette?.islandBg || '#101216',contentText=themes.resolveColor({theme,property:'text',fallback:'#ffffff',background:contentSurface}).color,linkOptions={layout:item.linksLayout || 'vertical',ownerBackground:background,backgroundImage,manualText:theme.palette?.textMode==='fixed',manualAccent:theme.palette?.accentMode==='fixed',palette:{surface:contentSurface,text:contentText,muted:contentText,accent:theme.palette?.accent || '#6a9cfc'}};
      const linkData=(item.links || []).map(link=>{const issueKey=actualLinkType(link)==='jira'?jiraIssueKey(link.url,window.location.origin):'',key=link.jiraSync===true && link.statusVisible!==false?issueKey:'',synced=key?jiraStatuses.get(key):null,iconUrl=link.jiraIcon==='issue'?(safeIssueIcon(link.jiraTypeIcon || '') || issueTypeIcon(issueKey)):'',icon=iconUrl?loadedImage(iconUrl):null;return {...link,issueIconImage:icon?.ready?icon.img:null,...(synced?{status:synced.name}:{}),...(synced?.color?{statusColorMode:'explicit',statusColor:synced.color}:{}),resolvedStatusColor:themes.resolveColor({theme,property:'accent',fallback:'#2559F6'}).color};});
      const badgeLinks=linkData.filter(link=>linkPosition(link)!=='content').map(link=>{const layout=linkVisuals.measureLinks(ctx,[link],available,{...linkOptions,layout:'horizontal',badgeRow:true});const row=layout.rows[0];return {id:link.id,position:linkPosition(link),linkLayout:{...layout,width:row?.w || layout.width}};});
      const noteText=item.kpi?.note || '',notePosition=item.kpi?.notePosition || 'auto',bottomNote=notePosition==='bottom',sideNote=!!noteText && !bottomNote && notePosition!=='below' && available>=300;
      const noteWidth=noteText?(sideNote?Math.min(120,available*.32):available):0;ctx.font=font(400,12,DISPLAY_FONT);const noteLines=noteWidth?splitLines(ctx,noteText,noteWidth):[];
      if(noteLines.some(line=>ctx.measureText(line).width>noteWidth+.05))issue(item.id,'Примечание KPI не помещается по ширине.');
      const header=badgeLayout.measure(ctx,{title:item.title,body:inlineImage?'':item.body,titleWeight:item.titleWeight,bodyWeight:item.bodyWeight,badges:[...themedBadges(item,theme),...badgeLinks],available:Math.max(1,available-(sideNote?noteWidth+10:0)),titleSize:isChild?16:18,bodySize:isChild?14:16,pad,titleColor:item.type==='accent'?bodyColor:title.color,bodyColor});
      let noteOffset=0;if(noteLines.length && !bottomNote){if(sideNote)header.height=Math.max(header.height,noteLines.length*16);else{noteOffset=header.height+(header.height?6:0);header.height=noteOffset+noteLines.length*16;}}

      for(const problem of header.issues)issue(item.id,problem.message+' «'+(item.title || 'элемент')+'»',problem.entityId || '',problem.entityId?'badge':'');
      ctx.font=font(item.bodyWeight,isChild?14:16,DISPLAY_FONT);const afterImage=inlineImage && item.body?splitLines(ctx,item.body,available):[];
      if(afterImage.some(line=>ctx.measureText(line).width>available+.05))issue(item.id,'Текст «'+(item.title || 'элемент')+'» не помещается по ширине');
      const table=measureTables(item,available,isChild,theme,background);
      const links=linkVisuals.measureLinks(ctx,linkData.filter(link=>linkPosition(link)==='content'),available,{...linkOptions,grouped:item.linksGroup==='grouped'}),tasks=linkVisuals.measureStatuses(ctx,(item.tasks || []).map(task=>{const key=jiraTaskKey(task,slideLinks,window.location.origin),synced=key?jiraStatuses.get(key):null;return {...task,...(synced?{status:synced.name}:{}),color:synced?.color || themes.resolveColor({explicit:task.color,mode:task.colorMode,theme,property:'accent',fallback:'#2559F6'}).color,...(task.linkId?{url:slideLinks.get(task.linkId)?.url || ''}:{})};}),available,{...linkOptions,grouped:item.tasksGroup==='grouped'});
      for(const [kind,layout] of [['links',links],...badgeLinks.map(link=>['links',link.linkLayout]),['tasks',tasks]])for(const problem of layout.issues){if(problem.severity==='warning')warnings.push({id:item.id,label:problem.message});else if(!(opts.select && problem.code==='url' && document.activeElement?.dataset.seEntityField==='url' && document.activeElement?.dataset.seEntityId===problem.entityId))issue(item.id,problem.message+' «'+(item.title || 'элемент')+'»',problem.entityId || '',kind);}
      const analytics=analyticsVisuals.measure(ctx,item,available,bodyColor,mutedInk(bodyColor,background),background,theme.palette?.accent || '#AEFF65');
      for(const problem of analytics.errors)issue(item.id,problem+' «'+(item.title || 'элемент')+'»');
      for(const problem of analytics.warnings)warnings.push({id:item.id,label:problem});
      const planOptions={palette:{background,surface:background,text:bodyColor,muted:bodyColor,mutedText:bodyColor,faded:mutedInk(bodyColor,background),accents:theme.palette?.accent?[theme.palette.accent]:undefined}};
      const themedPlan=(plan,field)=>({...plan,[field]:(plan[field] || []).map(entry=>({...entry,color:themes.resolveColor({explicit:entry.color,mode:entry.colorMode,theme,property:'accent',fallback:'#2559F6'}).color}))});
      const gantt=item.gantt?planVisuals.measureGantt(ctx,themedPlan(item.gantt,'activities'),available,planOptions):null;
      const calendar=item.calendar?planVisuals.measureCalendar(ctx,themedPlan(item.calendar,'events'),available,planOptions):null;
      for(const [kind,layout] of [['activities',gantt],['events',calendar]])if(layout)for(const problem of layout.issues){if(problem.severity==='warning')warnings.push({id:item.id,label:problem.message});else issue(item.id,problem.message+' «'+(item.title || 'элемент')+'»',problem.entityId || '',kind);}
      let cursor=pad+header.height;
      if(inlineImage)cursor+=(header.height?8:0)+95;
      if(afterImage.length)cursor+=(cursor>pad?6:0)+afterImage.length*(isChild?19:21);
      if(table.height)cursor+=(cursor>pad?8:0)+table.height;
      if(links.height)cursor+=(cursor>pad?(item.linksGroup!=='grouped' && links.rows.length && links.rows.every(row=>linkData.find(link=>link.id===row.entityId && textOnlyLink(link)))?3:8):0)+links.height;
      if(tasks.height)cursor+=(cursor>pad?8:0)+tasks.height;
      if(analytics.height)cursor+=(cursor>pad?8:0)+analytics.height;
      if(gantt?.height)cursor+=(cursor>pad?8:0)+gantt.height;
      if(calendar?.height)cursor+=(cursor>pad?8:0)+calendar.height;
      if(bottomNote && noteLines.length)cursor+=(cursor>pad?8:0)+noteLines.length*16;
      if(header.bottomHeight)cursor+=(cursor>pad?8:0)+header.bottomHeight;
      return {pad,header,noteLines,noteOffset,sideNote,bottomNote,img,table,links,tasks,analytics,gantt,calendar,theme,background,bodyColor,backgroundImage,inlineImage,afterImage,h:Math.max(backgroundImage?150:isChild?55:82,cursor+pad)};
    }
    function badgeHitRegions(item,header,x,y,height){
      const entries=[[header.top,y+header.pad],[header.bottom,y+height-header.pad-header.bottomHeight]],out=[];
      for(const [list,baseY] of entries)for(const entry of list)if(!entry.linkLayout)out.push({id:item.id,entityId:entry.id,entityKind:'badge',x:x+header.pad+entry.x,y:baseY+entry.y,w:entry.width,h:entry.height});
      return out;
    }
    function drawBlock(item,x,y,w,isChild=false,parentTheme=null,parentBackground='#0c0e10',targetHeight=null) {
      const data=measureBlock(item,w,isChild,parentTheme,parentBackground),pad=data.pad;
      // Text without a surface has no visible edge to extend. Keep its flow
      // and tell the author how to obtain a visible stretched element.
      const canStretch=item.type!=='text' || data.backgroundImage;
      if(Number.isFinite(targetHeight) && targetHeight>data.h+.01) {
        if(canStretch)data.h=targetHeight;
        else warnings.push({id:item.id,label:'Текстовый блок без подложки не растягивается. Используйте группу или остров с подложкой.'});
      }
      const radius=Math.max(0,Math.min(14,w/2,data.h/2));
      if(y+data.h>HEIGHT-29)issue(item.id,'Элемент «'+(item.title || 'без названия')+'» не помещается на слайде');
      if(item.type!=='text')roundRect(ctx,x,y,w,data.h,radius,data.background);
      if(data.backgroundImage && data.img?.ready){
        const image=data.img.img,ratio=item.imageMode==='cover'?Math.max(w/image.width,data.h/image.height):Math.min(w/image.width,data.h/image.height);
        ctx.save();ctx.beginPath();ctx.roundRect(x,y,w,data.h,radius);ctx.clip();ctx.drawImage(image,x+(w-image.width*ratio)/2,y+(data.h-image.height*ratio)/2,image.width*ratio,image.height*ratio);
        if(item.title || item.body || data.table.height || data.links.height || data.tasks.height || data.analytics.height || data.gantt?.height || data.calendar?.height || data.header.top.length || data.header.bottom.length){ctx.fillStyle='rgba(0,0,0,'+(Number(item.imageShade ?? 60)/100)+')';ctx.fillRect(x,y,w,data.h);}ctx.restore();
      }
      badgeLayout.draw(ctx,data.header,x,y,w,data.h);
      if(data.noteLines.length){ctx.save();ctx.font=font(400,12,DISPLAY_FONT);ctx.fillStyle=mutedInk(data.bodyColor,data.background);ctx.textBaseline='top';ctx.textAlign=data.sideNote?'right':'left';data.noteLines.forEach((line,i)=>ctx.fillText(line,data.sideNote?x+w-pad:x+pad,(data.bottomNote?y+data.h-pad-data.header.bottomHeight-(data.header.bottomHeight?8:0)-data.noteLines.length*16:y+pad+data.noteOffset)+i*16));ctx.restore();}
      let cy=y+pad+data.header.height;
      if(data.inlineImage){if(data.header.height)cy+=8;if(data.img.ready){const img=data.img.img,iw=Math.max(1,w-pad*2),factor=Math.min(iw/img.width,95/img.height);ctx.drawImage(img,x+pad+(iw-img.width*factor)/2,cy+(95-img.height*factor)/2,img.width*factor,img.height*factor);}cy+=95;}
      if(data.afterImage.length){if(cy>y+pad)cy+=6;ctx.font=font(item.bodyWeight,isChild?14:16,DISPLAY_FONT);ctx.fillStyle=data.bodyColor;data.afterImage.forEach((line,i)=>ctx.fillText(line,x+pad,cy+i*(isChild?19:21)));cy+=data.afterImage.length*(isChild?19:21);}
      if(data.table.height){if(cy>y+pad)cy+=8;for(const op of data.table.ops){if(op.kind==='table-rect'){ctx.fillStyle=op.color;ctx.fillRect(x+pad+op.x,cy+op.y,op.w,op.h);continue;}if(op.kind==='badge'){roundRect(ctx,x+pad+op.x,cy+op.y,op.w,op.h,5,op.color);continue;}if(op.kind==='link'){pageLinks.push({x:x+pad+op.x,y:cy+op.y,w:op.w,h:op.h,url:op.url,label:op.label});continue;}if(op.kind==='cell-links'){const lx=x+pad+op.x,ly=cy+op.y;for(const link of linkVisuals.drawLinks(ctx,op.layout,lx,ly,{x:lx,y:ly,w:op.layout.width,h:op.layout.height}))pageLinks.push({...link,ownerId:item.id,entityKind:'links'});continue;}ctx.font=font(op.weight,op.size,DISPLAY_FONT,op.fallback || 400);ctx.fillStyle=op.color;ctx.fillText(op.text,x+pad+op.x,cy+op.y);}cy+=data.table.height;}
      const entityHits=[],clip={x:Math.max(0,x),y:Math.max(0,y),w:Math.max(0,Math.min(WIDTH,x+w)-Math.max(0,x)),h:Math.max(0,Math.min(HEIGHT,y+data.h)-Math.max(0,y))};
      for(const [entries,baseY] of [[data.header.top,y+pad],[data.header.bottom,y+data.h-pad-data.header.bottomHeight]])for(const entry of entries){
        if(!entry.linkLayout)continue;
        const lx=x+pad+entry.x,ly=baseY+entry.y,layout=entry.linkLayout;
        for(const row of layout.rows){const box=row.hit || row,bx=lx+box.x,by=ly+box.y,left=Math.max(bx,clip.x),top=Math.max(by,clip.y),right=Math.min(bx+box.w,clip.x+clip.w),bottom=Math.min(by+box.h,clip.y+clip.h);if(right>left && bottom>top)entityHits.push({id:item.id,entityId:row.entityId,entityKind:'links',x:left,y:top,w:right-left,h:bottom-top,selection:{x:lx+row.x,y:ly+row.y,w:row.w,h:row.h}});}
        for(const link of linkVisuals.drawLinks(ctx,layout,lx,ly,clip))pageLinks.push({...link,ownerId:item.id,entityKind:'links'});
      }

      for(const [layout,kind,drawer] of [[data.links,'links',linkVisuals.drawLinks],[data.tasks,'tasks',linkVisuals.drawStatuses]]){
        if(!layout.height)continue;if(cy>y+pad)cy+=kind==='links' && item.linksGroup!=='grouped' && layout.rows.length && layout.rows.every(row=>(item.links || []).some(link=>link.id===row.entityId && textOnlyLink(link)))?3:8;
        for(const row of layout.rows){
          const box=row.hit || row,bx=x+pad+box.x,by=cy+box.y,left=Math.max(bx,clip.x),top=Math.max(by,clip.y),right=Math.min(bx+box.w,clip.x+clip.w),bottom=Math.min(by+box.h,clip.y+clip.h);
          const vx=Math.max(x+pad+row.x,clip.x),vy=Math.max(cy+row.y,clip.y),vr=Math.min(x+pad+row.x+row.w,clip.x+clip.w),vb=Math.min(cy+row.y+row.h,clip.y+clip.h);
          if(right>left && bottom>top)entityHits.push({id:item.id,entityId:row.entityId,entityKind:kind,x:left,y:top,w:right-left,h:bottom-top,...(vr>vx && vb>vy?{selection:{x:vx,y:vy,w:vr-vx,h:vb-vy}}:{})});
        }
        for(const link of drawer(ctx,layout,x+pad,cy,clip))pageLinks.push({...link,ownerId:item.id,entityKind:kind});cy+=layout.height;
      }
      if(data.analytics.height){if(cy>y+pad)cy+=8;ctx.save();ctx.beginPath();ctx.rect(x+pad,cy,Math.max(1,w-pad*2),data.analytics.height);ctx.clip();analyticsVisuals.draw(ctx,data.analytics,x+pad,cy);ctx.restore();cy+=data.analytics.height;}
      for(const [layout,kind,drawer,rows] of [[data.gantt,'activities',planVisuals.drawGantt,data.gantt?.rows],[data.calendar,'events',planVisuals.drawCalendar,data.calendar?.segments]]){
        if(!layout?.height)continue;if(cy>y+pad)cy+=8;
        ctx.save();ctx.beginPath();ctx.rect(x+pad,cy,Math.max(1,w-pad*2),layout.height);ctx.clip();drawer(ctx,layout,x+pad,cy);ctx.restore();
        for(const row of rows || [])entityHits.push({id:item.id,entityId:row.id,entityKind:kind,x:x+pad+row.x,y:cy+row.y,w:row.w,h:row.h});
        cy+=layout.height;
      }
      hit.push({id:item.id,x,y,w,h:data.h},...entityHits,...badgeHitRegions(item,data.header,x,y,data.h));return data.h;
    }
    function measureGroup(item,w,depth=0,parentTheme=null,parentBackground='#0c0e10',alignLastRow=false) {
      const pad=12,available=Math.max(1,w-pad*2),position=['top','bottom'].includes(item.titlePosition)?item.titlePosition:'inside';
      const theme=themes.resolveGroupTheme(parentTheme,item);for(const error of theme.issues)issue(item.id,error.message);
      const background=themes.resolveColor({explicit:item.backgroundColor,mode:item.backgroundColorMode,theme,property:'groupBg',fallback:depth%2?'#272a2e':'#1d1f23'}).color;
      const title=themes.resolveColor({explicit:item.titleColor,mode:item.titleColorMode,theme,property:'text',fallback:'#ffffff',background:position==='inside'?background:parentBackground});
      if(title.warning)warnings.push({id:item.id,label:'Цвет названия группы может быть плохо виден на фоне'});
      const bodyInk=themes.resolveColor({theme,property:'text',fallback:'#ffffff',background}),bodyColor=bodyInk.color;
      if(bodyInk.warning && item.body)warnings.push({id:item.id,label:'Цвет описания группы может быть плохо виден на фоне'});
      ctx.font=font(item.titleWeight,18,DISPLAY_FONT,700);const outside=position==='inside' || !item.title?[]:splitLines(ctx,item.title,available);
      if(outside.length>2)issue(item.id,'Заголовок группы «'+(item.title || 'без названия')+'» не помещается');
      const outsideLines=outside.slice(0,2),outsideHeight=outsideLines.length?outsideLines.length*23+6:0;
      const header=badgeLayout.measure(ctx,{title:position==='inside'?item.title:'',body:item.body,titleWeight:item.titleWeight,bodyWeight:item.bodyWeight,badges:themedBadges(item,theme),available,titleSize:18,bodySize:16,pad,titleColor:title.color,bodyColor});
      for(const problem of header.issues)issue(item.id,problem.message+' «'+(item.title || 'группа')+'»',problem.entityId || '',problem.entityId?'badge':'');
      const count=Math.max(1,Math.min(3,Number(item.innerColumns)||1)),ratios=groupRatios(count),weights=(ratios.find(option=>option[0]===item.innerRatio) || ratios[0])[2],total=weights.reduce((a,b)=>a+b,0),space=Math.max(1,w-pad*2-(count-1)*8),childWidths=weights.map(weight=>space*weight/total),childOffsets=childWidths.map((_,i)=>childWidths.slice(0,i).reduce((a,b)=>a+b,0)+i*8),children=item.children || [],rows=[];
      if(Math.min(...childWidths)<45 && children.length)issue(item.id,'Вложенная группа «'+(item.title || 'без названия')+'» слишком узкая');
      let cursor=pad+header.height;if(children.length && header.height)cursor+=8;
      for(let i=0;i<children.length;i+=count){
        const row=children.slice(i,i+count),last=alignLastRow && i+count>=children.length;
        const measures=row.map((child,index)=>child.type==='group'?measureGroup(child,childWidths[index],depth+1,theme,background,last):measureBlock(child,childWidths[index],true,theme,background));
        // An external bottom title belongs below the visible surface. Reserve
        // the largest such title across the row so all surface bottoms align.
        const bottoms=measures.map(value=>value.bottom || 0),bottomReserve=Math.max(0,...bottoms);
        const rowH=Math.max(...measures.map((value,index)=>value.h-bottoms[index]))+bottomReserve;
        rows.push({children:row,height:rowH,bottoms,bottomReserve});cursor+=rowH;if(i+count<children.length)cursor+=8;
      }
      if(header.bottomHeight)cursor+=(cursor>pad?8:0)+header.bottomHeight;
      const backgroundHeight=Math.max(pad*2,cursor+pad),top=position==='top'?outsideHeight:0,bottom=position==='bottom'?outsideHeight:0;
      return {pad,header,rows,childWidths,childOffsets,position,outsideLines,top,bottom,theme,background,titleColor:title.color,backgroundHeight,h:top+backgroundHeight+bottom};
    }
    function drawGroup(item,x,y,w,depth=0,parentTheme=null,parentBackground='#0c0e10',targetHeight=null) {
      const stretch=Number.isFinite(targetHeight),group=measureGroup(item,w,depth,parentTheme,parentBackground,stretch),pad=group.pad,bgY=y+group.top;
      const extra=stretch?Math.max(0,targetHeight-group.h):0;
      // External bottom titles and bottom badges stay below the children;
      // only the group's surface and final row acquire the additional height.
      group.backgroundHeight+=extra;group.h+=extra;
      if(group.outsideLines.length){ctx.font=font(item.titleWeight,18,DISPLAY_FONT,700);ctx.fillStyle=group.titleColor;const ty=group.position==='top'?y:y+group.top+group.backgroundHeight+6;group.outsideLines.forEach((line,i)=>ctx.fillText(line,x+pad,ty+i*23));}
      roundRect(ctx,x,bgY,w,group.backgroundHeight,14,group.background);
      badgeLayout.draw(ctx,group.header,x,bgY,w,group.backgroundHeight);hit.push({id:item.id,x,y,w,h:group.h},...badgeHitRegions(item,group.header,x,bgY,group.backgroundHeight));
      let yy=bgY+pad+group.header.height;if(group.rows.length && group.header.height)yy+=8;
      group.rows.forEach((row,rowIndex)=>{
        const isLast=stretch && rowIndex===group.rows.length-1,rowHeight=row.height+(isLast?extra:0);
        row.children.forEach((child,index)=>{
          const childX=x+pad+group.childOffsets[index],childW=group.childWidths[index],childTarget=rowHeight-row.bottomReserve+row.bottoms[index];
          if(child.type==='group')drawGroup(child,childX,yy,childW,depth+1,group.theme,group.background,childTarget);else drawBlock(child,childX,yy,childW,true,group.theme,group.background,childTarget);
        });
        yy+=rowHeight+8;
      });
      if(y+group.h>HEIGHT-29)issue(item.id,'Элемент «'+(item.title || 'без названия')+'» не помещается на слайде');return group.h;
    }
    const ratioWidths={half:[1,1],third:[1,2],quarter:[1,3]};
    // Applying a ratio only to its compatible fallback lets an older editor's
    // explicit switch to 2-asym/1/3 take precedence over a stale extension.
    const widths=documentValue.layout==='2'?ratioWidths[effectiveColumnRatio(documentValue)]:layouts[documentValue.layout], available=WIDTH-MARGIN*2-GAP*(widths.length-1), total=widths.reduce((a,b)=>a+b,0);let x=MARGIN;
    for(let i=0;i<widths.length;i++) {
      const w=available*widths[i]/total,items=documentValue.columns[i] || [];let y=116;
      const bottom=items.length>0 && documentValue.columnAlignments?.[i]==='bottom';
      for(let index=0;index<items.length;index++) {
        const item=items[index],targetHeight=bottom && index===items.length-1?Math.max(0,HEIGHT-29-y):null;
        const h=item.type==='group'?drawGroup(item,x,y,w,0,null,'#0c0e10',targetHeight):drawBlock(item,x,y,w,false,null,'#0c0e10',targetHeight);
        if(y+h>HEIGHT-29)issue(item.id,'Элемент «'+(item.title || 'без названия')+'» не помещается на слайде');
        y+=h+12;
      }
      x+=w+GAP;
    }
    if(opts.select && selected){
      const active=selectedEntityId && [...hit].reverse().find(e=>e.id===selected && e.entityId===selectedEntityId && (!selectedEntityKind || e.entityKind===selectedEntityKind));
      const box=active?.selection || active || [...hit].reverse().find(e=>e.id===selected && !e.entityId);
      if(box){ctx.strokeStyle='#4b8aff';ctx.lineWidth=3;ctx.strokeRect(box.x-2,box.y-2,box.w+4,box.h+4);}
    }
    return {hits:hit,problems:bad,links:pageLinks,warnings};
  }

  function fitCanvas() {
    if (!container) return;
    const canvas=container.querySelector('[data-se-canvas]');if(!canvas)return;
    const wrap=canvas.parentElement;
    const viewport=window.visualViewport?.height || window.innerHeight;
    for(const side of container.querySelectorAll('.se-side')) {
      if(window.innerWidth<=700 || (side.classList.contains('se-inspector') && window.innerWidth<=1100))side.style.maxHeight='none';
      else {
        // The fixed controls must never squeeze the scrollable list or form to
        // zero height when the panel begins close to the bottom of the window.
        // Let the editor's outer scroller reveal the rest of the panel instead.
        const fixed=side.querySelector(side.classList.contains('se-layers')?'.se-add':'.se-inspector-context');
        const sideStyle=getComputedStyle(side),fixedStyle=fixed?getComputedStyle(fixed):null;
        const size=value=>Number.parseFloat(value) || 0;
        const box=size(sideStyle.paddingTop)+size(sideStyle.paddingBottom)+size(sideStyle.borderTopWidth)+size(sideStyle.borderBottomWidth);
        const fixedHeight=fixed?fixed.getBoundingClientRect().height+size(fixedStyle.marginTop)+size(fixedStyle.marginBottom):0;
        const minimum=Math.ceil(box+fixedHeight+220);
        side.style.maxHeight=Math.max(180,minimum,viewport-Math.max(0,side.getBoundingClientRect().top)-12)+'px';
      }
    }
    const top=Math.max(0,wrap.getBoundingClientRect().top+12);
    const height=Math.max(160,viewport-top-28),availableWidth=Math.max(1,wrap.clientWidth-24);
    const fittedWidth=Math.min(availableWidth,height*WIDTH/HEIGHT);
    const canvasWidth=Math.floor(fittedWidth*canvasZoom);
    canvas.style.width=canvasWidth+'px';canvas.style.height=(canvasWidth*HEIGHT/WIDTH)+'px';
    canvas.style.maxWidth=canvasZoom>1?'none':'100%';
    canvas.style.flexShrink=canvasZoom>1?'0':'1';
    wrap.style.maxHeight=Math.floor(height+24)+'px';
    wrap.style.overflow=canvasZoom>1?'auto':'hidden';
    wrap.style.justifyContent=canvasZoom>1?'flex-start':'center';
    updatePreviewLinks();
  }
  function updatePreviewLinks(){
    if(!container)return;const canvas=container.querySelector('[data-se-canvas]'),wrap=canvas?.parentElement;if(!canvas || !wrap)return;
    const existing=new Map([...wrap.querySelectorAll('[data-se-preview-link]')].map(node=>[node.dataset.sePreviewLink,node]));
    if(!preview){existing.forEach(node=>node.remove());return;}
    const c=canvas.getBoundingClientRect(),w=wrap.getBoundingClientRect(),scaleX=c.width/WIDTH,scaleY=c.height/HEIGHT;
    for(const entry of linkRects){
      const link=existing.get(entry.entityId) || document.createElement('a');existing.delete(entry.entityId);link.dataset.sePreviewLink=entry.entityId;link.href=entry.url;link.target='_blank';link.rel='noopener noreferrer';link.setAttribute('aria-label',entry.label);link.className='se-preview-link';
      const box=entry.hit || entry;link.style.left=(c.left-w.left+wrap.scrollLeft+box.x*scaleX)+'px';link.style.top=(c.top-w.top+wrap.scrollTop+box.y*scaleY)+'px';link.style.width=(box.w*scaleX)+'px';link.style.height=(box.h*scaleY)+'px';if(!link.isConnected)wrap.appendChild(link);
    }
    existing.forEach(node=>node.remove());
    // Keep exact, non-overlapping canvas targets; offer larger keyboard targets
    // in an on-demand list without consuming permanent slide/canvas space.
    const main=container.querySelector('main.se-panel'),toolbar=main?.querySelector(':scope > .se-toolbar-main, :scope > .se-toolbar');if(!main || !toolbar)return;
    let details=toolbar.querySelector('[data-se-preview-link-list]');
    let list=main.querySelector(':scope > [data-se-preview-link-items]');
    if(!linkRects.length){details?.remove();list?.remove();return;}
    if(!details){
      details=document.createElement('details');details.dataset.sePreviewLinkList='';
      const summary=document.createElement('summary');summary.style.cssText='cursor:pointer;min-height:32px;display:flex;align-items:center;padding:5px 10px;border:1px solid var(--ozon-fcrm-border,#d5deea);border-radius:8px;background:var(--ozon-fcrm-surface,#fff)';
      summary.setAttribute('aria-controls','se-preview-link-items');details.appendChild(summary);toolbar.appendChild(details);
      // The toolbar scrolls with overflow-y:hidden. Put the floating panel in
      // the main panel instead, so it remains visible without changing layout.
      main.style.position='relative';list=document.createElement('div');list.dataset.sePreviewLinkItems='';list.id='se-preview-link-items';list.setAttribute('role','region');list.setAttribute('aria-label','Ссылки на текущем слайде');list.hidden=true;
      list.style.cssText='position:absolute;z-index:20;max-height:240px;overflow:auto;background:var(--ozon-fcrm-surface,#fff);border:1px solid var(--ozon-fcrm-border,#d5deea);border-radius:8px;box-shadow:0 6px 20px #0003';
      main.appendChild(list);
      details.addEventListener('toggle',()=>{list.hidden=!details.open;if(details.open)positionPreviewLinkList(main,summary,list);});
      summary.addEventListener('keydown',event=>{if(event.key==='Escape' && details.open){event.preventDefault();details.open=false;summary.focus();}else if(event.key==='Tab' && !event.shiftKey && details.open){const first=list.querySelector('a');if(first){event.preventDefault();first.focus();}}});
      list.addEventListener('keydown',event=>{const first=list.querySelector('a');if(event.key==='Escape'){event.preventDefault();details.open=false;summary.focus();}else if(event.key==='Tab' && event.shiftKey && event.target===first){event.preventDefault();summary.focus();}});
    }
    const signature=JSON.stringify(linkRects.map(entry=>[entry.entityId,entry.url,entry.label]));
    if(details.dataset.seSignature!==signature){
      const summary=details.querySelector('summary');
      summary.textContent='Ссылки на слайде: '+linkRects.length;list.replaceChildren();
      linkRects.forEach((entry,index)=>{const a=document.createElement('a');a.href=entry.url;a.target='_blank';a.rel='noopener noreferrer';a.textContent=(index+1)+'. '+entry.label+' — '+entry.url;a.style.cssText='display:flex;align-items:center;min-height:32px;padding:7px 10px;overflow-wrap:anywhere;white-space:normal;color:var(--ozon-fcrm-link,#005bff)';a.addEventListener('focus',()=>{a.style.outline='2px solid var(--ozon-fcrm-focus,#005bff)';a.style.outlineOffset='-2px';});a.addEventListener('blur',()=>{a.style.outline='';a.style.outlineOffset='';});list.appendChild(a);});
      details.dataset.seSignature=signature;
    }
    if(details.open)positionPreviewLinkList(main,details.querySelector('summary'),list);
  }
  function positionPreviewLinkList(main,summary,list){
    const panel=main.getBoundingClientRect(),anchor=summary.getBoundingClientRect(),width=Math.max(1,Math.min(440,main.clientWidth-16));
    const viewport=window.visualViewport?.height || window.innerHeight,below=viewport-anchor.bottom-8,above=anchor.top-8,openAbove=below<100 && above>below;
    list.style.width=width+'px';list.style.left=Math.max(0,Math.min(main.clientWidth-width,anchor.left-panel.left))+'px';
    list.style.maxHeight=Math.max(32,Math.min(240,openAbove?above:below))+'px';
    list.style.top=openAbove?'auto':(anchor.bottom-panel.top+2)+'px';list.style.bottom=openAbove?(panel.bottom-anchor.top+2)+'px':'auto';
  }
  function inspectorMaximum(){return Math.max(280,Math.min(640,Math.floor(window.innerWidth*.35)));}
  function applyInspectorWidth() {
    if(!container)return;
    const effective=Math.max(280,Math.min(inspectorWidth,inspectorMaximum())),grid=container.querySelector('.se-columns'),separator=container.querySelector('[data-se-inspector-separator]');
    if(grid)grid.style.setProperty('--se-inspector-width',effective+'px');
    if(separator){separator.setAttribute('aria-valuemin','280');separator.setAttribute('aria-valuemax',String(inspectorMaximum()));separator.setAttribute('aria-valuenow',String(effective));separator.setAttribute('aria-valuetext',effective+' пикселей');}
    const narrow=container.querySelector('[data-se-action="inspector-narrow"]'),wide=container.querySelector('[data-se-action="inspector-widen"]');
    if(narrow)narrow.disabled=window.innerWidth<=1100 || effective<=280;if(wide)wide.disabled=window.innerWidth<=1100 || effective>=inspectorMaximum();
    fitCanvas();
  }
  function storeUiPreferences() {try{localStorage.setItem(UI_PREF_KEY,JSON.stringify({inspectorWidth,canvasZoom}));}catch(error){setMessage('Не удалось сохранить настройку ширины или масштаба в браузере.','error');}}
  function setInspectorWidth(value,persist=true){inspectorWidth=Math.max(280,Math.min(inspectorMaximum(),Math.round(value)));applyInspectorWidth();if(persist)storeUiPreferences();}
  function onInspectorPointerDown(event){pointerFocusPending=true;const handle=event.target.closest?.('[data-se-inspector-separator]');if(!handle || window.innerWidth<=1100)return;event.preventDefault();handle.focus();inspectorDrag={x:event.clientX,width:Math.min(inspectorWidth,inspectorMaximum()),pointerId:event.pointerId};handle.setPointerCapture?.(event.pointerId);}
  function onInspectorPointerMove(event){if(inspectorDrag && event.pointerId===inspectorDrag.pointerId)setInspectorWidth(inspectorDrag.width+inspectorDrag.x-event.clientX,false);}
  function onInspectorPointerUp(event){pointerFocusPending=false;if(inspectorDrag && event.pointerId===inspectorDrag.pointerId){inspectorDrag=null;storeUiPreferences();}}
  function scheduleFit() {
    if(fitFrame)cancelAnimationFrame(fitFrame);
    fitFrame=requestAnimationFrame(()=>{fitFrame=0;fitCanvas();});
  }
  function observeLayout() {
    if(typeof ResizeObserver==='undefined' || !container)return;
    if(!layoutObserver)layoutObserver=new ResizeObserver(scheduleFit);
    layoutObserver.disconnect();
    container.querySelectorAll('.se-head,[data-se-message],[data-se-overflow],[data-se-content-warnings],[data-se-export-errors]').forEach(element=>layoutObserver.observe(element));
  }
  function redraw() {
    if(!container)return;
    const canvas=container.querySelector('[data-se-canvas]');if(!canvas)return;
    const result=draw(canvas,doc,{select:!preview});hits=result.hits;linkRects=result.links;problems=result.problems;
    const invalidCoverSlides=deck.slides.map((slide,index)=>({slide,index})).filter(({slide})=>coverPositionDrafts.has(coverPositionDraftKey(slide.id)));
    const error=container.querySelector('[data-se-overflow]');
    if(error){const entries=problems.map(p=>'<button type="button" class="se-problem" data-se-select="'+escapeHtml(p.id)+'" data-se-problem-entity="'+escapeHtml(p.entityId)+'" data-se-problem-kind="'+escapeHtml(p.kind)+'">'+escapeHtml(p.label)+'</button>').concat(invalidCoverSlides.map(({slide,index})=>'<button type="button" class="se-problem" data-se-error-slide="'+escapeHtml(slide.id)+'" data-se-error-item="title">Слайд '+(index+1)+': исправьте положение заголовка</button>'));error.hidden=!entries.length;error.innerHTML=entries.length?'<strong>Исправьте перед выгрузкой:</strong> '+entries.join(' '):'';}
    const warning=container.querySelector('[data-se-content-warnings]');if(warning){warning.hidden=!result.warnings.length;warning.textContent=[...new Set(result.warnings.map(value=>value.label))].join(' · ');}
    for(const button of container.querySelectorAll('[data-se-action="pdf"],[data-se-action="pptx"]')){button.disabled=!!problems.length || !!invalidCoverSlides.length;button.title=button.disabled?'Исправьте отмеченные элементы':'';}
    fitCanvas();scheduleFit();
  }
  function labels(type) {return ({text:'Текст',card:'Остров',accent:'Акцентная шапка',group:'Группа',island:'Остров',image:'Изображение',calendar:'Календарь'})[type] || 'Элемент';}
  function layerName(item) {return labels(item.type)+': '+(item.title || 'без названия');}
  function layerAccessibleName(item,level,parents) {return layerName(item)+'. Уровень вложенности '+level+(parents.length?'. Группы: '+parents.join(' → '):'');}
  function tree() {
    function items(list,depth,parents=[]) {
      return list.map(item=>{
        const label=layerName(item),level=depth+1;
        return '<button type="button" draggable="true" data-se-select="'+escapeHtml(item.id)+'" data-se-depth="'+level+'" aria-pressed="'+(selected===item.id)+'" aria-label="'+escapeHtml(layerAccessibleName(item,level,parents))+'" title="Перетащите для перемещения" class="se-layer '+(item.type==='group'?'se-layer-group ':'')+(selected===item.id?'is-active':'')+'">'+escapeHtml(label)+'</button>'+
          (item.type==='group' && item.children?.length ? '<div class="se-tree-children">'+items(item.children,depth+1,[...parents,item.title || 'без названия'])+'</div>' : '');
      }).join('');
    }
    return doc.columns.map((col,i)=>'<div class="se-tree-col" data-se-drop-column="'+i+'"><strong>Колонка '+(i+1)+'</strong>'+items(col,0)+(col.length?'':'<p class="se-hint">Пока пусто</p>')+'</div>').join('');
  }
  function syncLayerNames() {
    const left=container?.querySelector('.se-left-scroll');if(!left)return;
    const layers=new Map([...left.querySelectorAll('.se-layer[data-se-depth]')].map(layer=>[layer.dataset.seSelect,layer]));
    function visit(list,depth,parents) {
      for(const item of list){
        const layer=layers.get(item.id);
        if(layer){layer.textContent=layerName(item);layer.setAttribute('aria-label',layerAccessibleName(item,depth+1,parents));}
        if(item.type==='group')visit(item.children || [],depth+1,[...parents,item.title || 'без названия']);
      }
    }
    doc.columns.forEach(column=>visit(column,0,[]));
  }
  const palette=['#0C0E10','#AEFF65','#2559F6','#8E86F9','#FA0F55','#1D1F23','#FFCA56'];
  const colorNames={'#0C0E10':'Чёрный','#AEFF65':'Зелёный','#2559F6':'Синий','#8E86F9':'Сиреневый','#FA0F55':'Розовый','#1D1F23':'Тёмный','#FFCA56':'Жёлтый'};
  function colorOptions(value,selectCurrent=true) {
    const current=validColor(value,'#AEFF65').toUpperCase();
    return (palette.includes(current)?'':'<option value="'+current+'" '+(selectCurrent?'selected':'')+'>Свой цвет '+current+'</option>')+
      palette.map(c=>'<option value="'+c+'" '+(selectCurrent && current===c?'selected':'')+'>'+colorNames[c]+'</option>').join('');
  }
  function weightOptions(value,fallback=400) {
    const current=weight(value,fallback);
    return [[300,'Тонкая'],[400,'Обычная'],[700,'Жирная']].map(([n,label])=>'<option value="'+n+'" '+(n===current?'selected':'')+'>'+label+'</option>').join('');
  }
  function weightedField(title,fieldAttr,value,weightAttr,weightValue,multiline=false,fallback=400) {
    const control=multiline?'<textarea '+fieldAttr+' rows="3">'+escapeHtml(value)+'</textarea>':'<input '+fieldAttr+' value="'+escapeHtml(value)+'">';
    return '<div class="se-field"><label>'+escapeHtml(title)+control+'</label><label class="se-weight">Толщина<select '+weightAttr+' aria-label="Толщина: '+escapeHtml(title)+'">'+weightOptions(weightValue,fallback)+'</select></label></div>';
  }
  function sectionKey(item,name){return deck.activeId+'|'+item.id+'|'+name;}
  function disclosure(item,name,title,summary,content) {
    const key=sectionKey(item,name),open=sectionState.get(key)===true;
    return '<details class="se-section se-disclosure" data-se-details="'+name+'" data-se-section-key="'+escapeHtml(key)+'" '+(open?'open':'')+'><summary><strong>'+escapeHtml(title)+'</strong><span>'+escapeHtml(summary)+'</span></summary>'+content+'</details>';
  }
  function itemColorContext(target) {
    function visit(list,parentTheme,parentBackground,depth,isChild){
      for(const item of list){
        const group=item.type==='group',theme=group?themes.resolveGroupTheme(parentTheme,item):themes.resolveElementTheme(parentTheme,item);
        const background=group?themes.resolveColor({explicit:item.backgroundColor,mode:item.backgroundColorMode,theme,property:'groupBg',fallback:depth%2?'#272a2e':'#1d1f23'}).color:
          item.type==='accent'?themes.resolveColor({explicit:item.color,mode:item.colorMode,theme,property:'accent',fallback:'#AEFF65'}).color:
          item.type==='text'?parentBackground:themes.resolveColor({explicit:item.backgroundColor,mode:item.backgroundColorMode,theme,property:'islandBg',fallback:isChild?'#0c0e10':'#1d1f23'}).color;
        if(item===target)return {theme,background};
        if(group){const found=visit(item.children || [],theme,background,depth+1,true);if(found)return found;}
      }
      return null;
    }
    for(const column of doc.columns){const found=visit(column,null,'#0c0e10',0,false);if(found)return found;}
    return {theme:null,background:'#1d1f23'};
  }
  function tableColorWarning(item,row){const {theme,background}=itemColorContext(item);return themes.resolveColor({explicit:row.highlightColor,mode:row.highlightColorMode,theme,property:'accent',fallback:'#AEFF65',background}).warning;}
  function tableColumnSource(col,index){return Number.isInteger(col.source)?col.source:index;}
  function tableColumnWidth(cols,index){const value=cols[index]?.width;if(Number.isInteger(value) && value>=1 && value<=100)return value;if(index===0)return 10;const count=Math.max(1,cols.length-1),base=Math.floor(90/count),remainder=90-base*count;return base+(index<=remainder?1:0);}
  function tableWidthMessage(cols){const total=cols.reduce((sum,col,i)=>sum+tableColumnWidth(cols,i),0);return total===100?'Сумма: 100%.':'Сумма: '+total+'%. Для точных процентов задайте в сумме 100%; сейчас ширины пересчитаны пропорционально.';}
  function moveTableColumn(table,from,to){const cols=table.gridColumns;if(!Array.isArray(cols) || !Number.isInteger(from) || !Number.isInteger(to) || from<0 || to<0 || from>=cols.length || to>=cols.length || from===to)return false;cols.forEach((col,i)=>{if(col.source===undefined)col.source=i;if(col.width===undefined)col.width=tableColumnWidth(cols,i);});[cols[from],cols[to]]=[cols[to],cols[from]];return true;}
  function parseTableClipboard(input){
    const text=String(input || '').replace(/\r\n?/g,'\n');if(text.length>100000)throw new Error('Вставьте не более 100 000 символов.');let rows=[],row=[],cell='',quoted=false,closed=false;
    function pushCell(){row.push(cell);cell='';closed=false;}function pushRow(){pushCell();rows.push(row);row=[];}
    for(let i=0;i<text.length;i++){const ch=text[i];if(quoted){if(ch==='"' && text[i+1]==='"'){cell+='"';i++;}else if(ch==='"'){quoted=false;closed=true;}else cell+=ch;}else if(ch==='"' && !cell && !closed)quoted=true;else if(ch==='\t')pushCell();else if(ch==='\n')pushRow();else{if(closed && !/\s/.test(ch))throw new Error('Проверьте кавычки во вставленных данных.');cell+=ch;}}
    if(quoted)throw new Error('Во вставленных данных не закрыты кавычки.');if(cell || row.length)pushRow();while(rows.length && rows[rows.length-1].every(v=>!v.trim()))rows.pop();if(!rows.length)throw new Error('Вставьте скопированные ячейки.');if(rows.length>200 || rows.some(r=>r.length>6))throw new Error('Можно вставить до 200 строк и 6 столбцов.');return rows;
  }
  function adjustCellHighlights(row,source,before,after){const setting=row?.cellSettings?.[source],ranges=setting?.inlineHighlights;if(!Array.isArray(ranges) || before===after)return;let left=0;while(left<before.length && left<after.length && before[left]===after[left])left++;let oldEnd=before.length,newEnd=after.length;while(oldEnd>left && newEnd>left && before[oldEnd-1]===after[newEnd-1]){oldEnd--;newEnd--;}const delta=newEnd-oldEnd;setting.inlineHighlights=ranges.flatMap(range=>{let start=range.start,end=range.end;if(end<=left)return [{start,end}];if(start>=oldEnd)return [{start:start+delta,end:end+delta}];if(start<=left && end>=oldEnd)return [{start,end:end+delta}].filter(v=>v.end>v.start);if(start<left)return [{start,end:left}].filter(v=>v.end>v.start);if(end>oldEnd)return [{start:newEnd,end:end+delta}].filter(v=>v.end>v.start);return [];});}
  function highlightPreview(text,ranges){const source=String(text || ''),valid=(ranges || []).filter(r=>Number.isInteger(r.start) && Number.isInteger(r.end) && r.start>=0 && r.end>r.start && r.end<=source.length).sort((a,b)=>a.start-b.start);let pos=0,html='';for(const range of valid){if(range.start<pos)continue;html+=escapeHtml(source.slice(pos,range.start))+'<mark>'+escapeHtml(source.slice(range.start,range.end))+'</mark>';pos=range.end;}return html+escapeHtml(source.slice(pos));}
  function tableModalMarkup(){
    if(!tableModal || pendingConfirm)return '';const item=find(tableModal.itemId)?.item,table=item?.tables?.find(value=>value.id===tableModal.tableId);if(!table?.gridColumns)return '';
    const tid=escapeHtml(table.id),cols=table.gridColumns,rows=table.rows.filter(row=>row.kind==='item');if(!rows.some(row=>row.id===tableModal.rowId))tableModal.rowId=rows[0]?.id || '';if(!cols.some((col,i)=>tableColumnSource(col,i)===tableModal.source))tableModal.source=tableColumnSource(cols[0],0);
    const field=(row,source)=>source===0?'data-se-table-row-field="number"':source===1?'data-se-table-row-field="text"':'data-se-table-cell="'+(source-2)+'"',value=(row,source)=>source===0?row.number:source===1?row.text:(row.extraCells?.[source-2] || ''),rowAttrs=(row,source)=>field(row,source)+' data-se-row-id="'+escapeHtml(row.id)+'" data-se-table-id="'+tid+'"';
    const head=cols.map((col,i)=>'<th><label>Заголовок <input data-se-table-column="title" data-se-column-index="'+i+'" data-se-table-id="'+tid+'" value="'+escapeHtml(col.title)+'"></label><div class="se-modal-column"><select data-se-table-column="type" data-se-column-index="'+i+'" data-se-table-id="'+tid+'" aria-label="Вид столбца '+(i+1)+'"><option value="text" '+(col.type==='text'?'selected':'')+'>Текст</option><option value="badge" '+(col.type==='badge'?'selected':'')+'>Бейдж</option><option value="link" '+(col.type==='link'?'selected':'')+'>Ссылка</option></select><input type="number" min="1" max="100" data-se-table-column="width" data-se-column-index="'+i+'" data-se-table-id="'+tid+'" value="'+tableColumnWidth(cols,i)+'" aria-label="Ширина столбца '+(i+1)+', %"><span>%</span><button type="button" data-se-table-column-move="left" data-se-column-index="'+i+'" data-se-table-id="'+tid+'" '+(i===0?'disabled':'')+' aria-label="Столбец '+(i+1)+' левее">←</button><button type="button" data-se-table-column-move="right" data-se-column-index="'+i+'" data-se-table-id="'+tid+'" '+(i===cols.length-1?'disabled':'')+' aria-label="Столбец '+(i+1)+' правее">→</button></div>'+(col.type==='badge'?'<label>Цвет по умолчанию <input type="color" data-se-table-column="color" data-se-column-index="'+i+'" data-se-table-id="'+tid+'" value="'+validColor(col.color,'#2559F6')+'"></label>':'')+'</th>').join('');
    const body=table.rows.map(row=>{if(row.kind==='section')return '<tr><td colspan="'+cols.length+'"><label>Раздел <input data-se-table-row-field="text" data-se-row-id="'+escapeHtml(row.id)+'" data-se-table-id="'+tid+'" value="'+escapeHtml(row.text)+'"></label><button type="button" data-se-table-row-action="delete" data-se-row-id="'+escapeHtml(row.id)+'" data-se-table-id="'+tid+'">Удалить раздел</button></td></tr>';return '<tr>'+cols.map((col,i)=>{const source=tableColumnSource(col,i),active=tableModal.rowId===row.id && tableModal.source===source;return '<td class="'+(active?'is-active':'')+'"><textarea rows="2" '+rowAttrs(row,source)+' data-se-modal-cell="'+source+'" data-se-modal-row="'+escapeHtml(row.id)+'" aria-label="'+escapeHtml((col.title || 'Столбец '+(i+1))+', строка')+'">'+escapeHtml(value(row,source))+'</textarea>'+(row.cellSettings?.[source]?.inlineHighlights?.length?'<div class="se-cell-highlight-preview" aria-label="Акценты ячейки">'+highlightPreview(value(row,source),row.cellSettings[source].inlineHighlights)+'</div>':'')+'</td>';}).join('')+'</tr>';}).join('');
    const row=rows.find(value=>value.id===tableModal.rowId),index=cols.findIndex((col,i)=>tableColumnSource(col,i)===tableModal.source),col=cols[index],source=tableModal.source,settings=row?.cellSettings?.[source] || {},attr=key=>'data-se-table-setting="'+key+'" data-se-column-index="'+source+'" data-se-row-id="'+escapeHtml(row.id)+'" data-se-table-id="'+tid+'"';
    const cellContext=row?{tableId:table.id,rowId:row.id,source}:null,cellLinks=row?(settings.links || []):[],cellAttr=row?'data-se-cell-link-table="'+tid+'" data-se-cell-link-row="'+escapeHtml(row.id)+'" data-se-cell-link-source="'+source+'"':'';
    const cellLinkEditor=row?'<div class="se-option-group"><strong>Ссылки Jira / Planner / Figma</strong><label>Расположение ссылок<select '+attr('linksLayout')+'><option value="vertical" '+((settings.linksLayout || 'vertical')==='vertical'?'selected':'')+'>Вертикально</option><option value="horizontal" '+(settings.linksLayout==='horizontal'?'selected':'')+'>Горизонтально</option></select></label><label>Оформление списка<select '+attr('linksGroup')+'><option value="separate" '+((settings.linksGroup || 'separate')==='separate'?'selected':'')+'>Отдельные элементы</option><option value="grouped" '+(settings.linksGroup==='grouped'?'selected':'')+'>Общий блок с разделителями</option></select></label>'+cellLinks.map((link,i)=>'<details class="se-table-row" data-se-cell-link-detail="'+escapeHtml(link.id)+'" '+(link.id===tableModal.linkId?'open':'')+'><summary>'+escapeHtml(link.label || 'Без названия')+'</summary>'+entityFields({...item,linksLayout:settings.linksLayout || 'vertical'},'links',link,cellContext)+'<div class="se-actions"><button type="button" data-se-cell-link-action="up" data-se-entity-id="'+escapeHtml(link.id)+'" '+cellAttr+' '+(i===0?'disabled':'')+'>↑ Выше</button><button type="button" data-se-cell-link-action="down" data-se-entity-id="'+escapeHtml(link.id)+'" '+cellAttr+' '+(i===cellLinks.length-1?'disabled':'')+'>↓ Ниже</button><button type="button" data-se-cell-link-action="delete" data-se-entity-id="'+escapeHtml(link.id)+'" '+cellAttr+'>Удалить ссылку</button></div></details>').join('')+'<button type="button" data-se-cell-link-action="add" '+cellAttr+'>+ Добавить ссылку</button><p class="se-hint">Ссылки располагаются внутри ячейки: сверху, в содержимом или снизу.</p></div>':'';
    const panel=row && col?'<h4>Ячейка: '+escapeHtml(col.title || 'Столбец '+(index+1))+'</h4><div class="se-actions"><button type="button" data-se-table-row-action="up" data-se-row-id="'+escapeHtml(row.id)+'" data-se-table-id="'+tid+'" '+(table.rows.indexOf(row)===0?'disabled':'')+'>↑ Строку</button><button type="button" data-se-table-row-action="down" data-se-row-id="'+escapeHtml(row.id)+'" data-se-table-id="'+tid+'" '+(table.rows.indexOf(row)===table.rows.length-1?'disabled':'')+'>↓ Строку</button><button type="button" class="se-delete" data-se-table-row-action="delete" data-se-row-id="'+escapeHtml(row.id)+'" data-se-table-id="'+tid+'">Удалить строку</button></div><label>Текст<textarea rows="3" '+rowAttrs(row,source)+' data-se-modal-panel="'+source+'" data-se-modal-row="'+escapeHtml(row.id)+'">'+escapeHtml(value(row,source))+'</textarea></label><div class="se-actions"><button type="button" data-se-cell-highlight="add" data-se-highlight-from="panel" data-se-row-id="'+escapeHtml(row.id)+'" data-se-column-index="'+source+'" data-se-table-id="'+tid+'">Выделить выбранный текст</button>'+(settings.inlineHighlights?.length?'<button type="button" data-se-cell-highlight="clear" data-se-row-id="'+escapeHtml(row.id)+'" data-se-column-index="'+source+'" data-se-table-id="'+tid+'">Убрать выделения</button>':'')+'</div><div class="se-cell-highlight-preview" aria-label="Предпросмотр акцентов">'+highlightPreview(value(row,source),settings.inlineHighlights)+'</div><label>Дополнительный акцент<input '+attr('accent')+' value="'+escapeHtml(settings.accent || '')+'"></label><label>Примечание<textarea rows="2" '+attr('note')+'>'+escapeHtml(settings.note || '')+'</textarea></label>'+(col.type==='badge'?'<label>Цвет бейджа<input type="color" '+attr('color')+' value="'+validColor(settings.color,col.color)+'"></label>':'')+(settings.url || settings.jiraSync?'<details class="se-option-group"><summary>Прежняя ссылка ячейки</summary><p class="se-hint">Сохранена для совместимости. Новые ссылки добавляйте ниже.</p><label>Ссылка HTTP(S)<input '+attr('url')+' value="'+escapeHtml(settings.url || '')+'"></label><label class="se-check"><input type="checkbox" '+attr('jiraSync')+' '+(settings.jiraSync?'checked':'')+'> Показывать статус задачи Jira</label>'+(settings.jiraSync?'<label>Вид статуса<select '+attr('statusStyle')+'><option value="text" '+((settings.statusStyle || 'text')==='text'?'selected':'')+'>Текст</option><option value="jira" '+(settings.statusStyle==='jira'?'selected':'')+'>Бейдж: цвет Jira</option><option value="neutral" '+(settings.statusStyle==='neutral'?'selected':'')+'>Бейдж: нейтральный</option></select></label>':'')+'</details>':'')+(source===1 && row.highlight?'<div class="se-option-group"><strong>Прежнее выделение строки</strong>'+weightedField('Текст выделения',rowAttrs(row,1).replace('data-se-table-row-field="text"','data-se-table-row-field="highlight"'),row.highlight,'data-se-table-row-field="highlightWeight" data-se-row-id="'+escapeHtml(row.id)+'" data-se-table-id="'+tid+'"',row.highlightWeight,false,700)+'</div>':'')+cellLinkEditor:'<p>Добавьте строку и выберите ячейку.</p>';
    return '<div class="se-modal-backdrop '+(tableModal.fullscreen?'se-table-fullscreen':'')+'"><div class="se-modal se-table-modal" role="dialog" aria-modal="true" aria-labelledby="se-table-modal-title"><div class="se-table-modal-head"><h3 id="se-table-modal-title">Редактор таблицы</h3><div class="se-actions"><button type="button" data-se-action="table-modal-fullscreen" aria-pressed="'+(tableModal.fullscreen===true)+'">'+(tableModal.fullscreen?'Обычный размер':'На весь экран')+'</button><button type="button" data-se-action="table-modal-close">Готово</button></div></div><p>Выберите ячейку: текст и её оформление доступны рядом. Изменения сохраняются автоматически.</p><p data-se-table-modal-message role="status" class="se-table-modal-message '+(messageKind==='error'?'is-error':'')+'" '+(message?'':'hidden')+'>'+escapeHtml(message)+'</p><div class="se-table-modal-layout"><div class="se-table-modal-main"><div class="se-data-scroll"><table class="se-table-modal-grid"><thead><tr>'+head+'</tr></thead><tbody>'+body+'</tbody></table></div><p class="se-hint" data-se-table-width-sum="'+tid+'" role="status">'+escapeHtml(tableWidthMessage(cols))+'</p><div class="se-actions"><button type="button" data-se-action="table-add-item" data-se-table-id="'+tid+'">+ Строка</button><button type="button" data-se-action="table-add-section" data-se-table-id="'+tid+'">+ Раздел</button><button type="button" data-se-action="table-add-column" data-se-table-id="'+tid+'" '+(cols.length>=6?'disabled':'')+'>+ Столбец</button>'+(cols.length>2?'<button type="button" data-se-action="table-remove-column" data-se-table-id="'+tid+'">Удалить последний столбец</button>':'')+'</div><details class="se-paste"><summary>Вставить таблицу из Excel</summary><p>Скопируйте ячейки и вставьте через Ctrl+V. Строки добавятся к существующим.</p><textarea data-se-table-paste="'+tid+'" rows="3">'+escapeHtml(analyticsPasteDrafts.get(item.id+'|table|'+table.id) || '')+'</textarea><label class="se-check"><input type="checkbox" data-se-table-paste-header="'+tid+'"> Первая строка — заголовки</label><button type="button" data-se-action="table-paste" data-se-table-id="'+tid+'">Добавить строки</button></details></div><aside class="se-table-modal-cell">'+panel+'</aside></div></div></div>';
  }
  function tableEditor(item) {
    const tables=item.tables || [];
    if(!tables.length)return disclosure(item,'table','Таблицы','Нет таблиц','<p class="se-hint">Номера, пункты и разделы внутри острова.</p><button type="button" data-se-action="add-table">+ Добавить таблицу</button>');
    const content=tables.map((table,tableIndex)=>{
    const tableId=escapeHtml(table.id),tableKey=sectionKey(item,'table-'+table.id),tableOpen=sectionState.get(tableKey)!==false;
    if(table.gridColumns)return '<details class="se-table-row" data-se-table="'+tableId+'" data-se-table-key="'+escapeHtml(tableKey)+'" '+(tableOpen?'open':'')+'><summary>Таблица '+(tableIndex+1)+' · '+table.rows.length+' строк</summary><button type="button" data-se-action="table-modal-open" data-se-table-id="'+tableId+'">Открыть редактор таблицы</button><div class="se-actions"><button type="button" data-se-table-action="up" data-se-table-id="'+tableId+'" '+(tableIndex===0?'disabled':'')+'>↑ Выше</button><button type="button" data-se-table-action="down" data-se-table-id="'+tableId+'" '+(tableIndex===tables.length-1?'disabled':'')+'>↓ Ниже</button><button type="button" class="se-delete" data-se-action="delete-table" data-se-table-id="'+tableId+'">Удалить таблицу</button></div></details>';
    const rows=table.rows.map((row,index)=>{
      const rowId=escapeHtml(row.id),open=activeTableRow===row.id?' open':'';
      const summary=row.kind==='section'?'Раздел: '+(row.text || 'без названия'):'Пункт: '+[row.number,row.text].filter(Boolean).join(' ');
      const attr=key=>'data-se-table-row-field="'+key+'" data-se-row-id="'+rowId+'" data-se-table-id="'+tableId+'"';
      let fields='';
      if(row.kind==='section') fields=weightedField('Название раздела',attr('text'),row.text,attr('weight'),row.weight,false,700);
      else {
        fields=weightedField(table.gridColumns?(table.gridColumns.find((col,i)=>tableColumnSource(col,i)===0)?.title || 'Первый исходный столбец'):'Номер',attr('number'),row.number,attr('numberWeight'),row.numberWeight);
        fields+=weightedField(table.gridColumns?(table.gridColumns.find((col,i)=>tableColumnSource(col,i)===1)?.title || 'Второй исходный столбец'):'Текст пункта',attr('text'),row.text,attr('textWeight'),row.textWeight,true);
        if(table.gridColumns){fields+=table.gridColumns.map((col,i)=>({col,i,source:tableColumnSource(col,i)})).filter(x=>x.source>=2).map(({col,i,source})=>'<label>'+escapeHtml(col.title || 'Столбец '+(i+1))+'<input data-se-table-cell="'+(source-2)+'" data-se-row-id="'+rowId+'" data-se-table-id="'+tableId+'" value="'+escapeHtml(row.extraCells?.[source-2] || '')+'"></label>').join('');fields+=table.gridColumns.map((col,i)=>{const source=tableColumnSource(col,i),setting=row.cellSettings?.[source] || {},attr=key=>'data-se-table-setting="'+key+'" data-se-column-index="'+source+'" data-se-row-id="'+rowId+'" data-se-table-id="'+tableId+'"';return '<div class="se-option-group"><strong>'+escapeHtml(col.title || 'Столбец '+(i+1))+'</strong><label>Акцент<input '+attr('accent')+' value="'+escapeHtml(setting.accent || '')+'" placeholder="Необязательно"></label><label>Примечание<textarea '+attr('note')+' rows="2">'+escapeHtml(setting.note || '')+'</textarea></label>'+(col.type==='badge'?'<label>Цвет бейджа этой строки<input type="color" '+attr('color')+' value="'+validColor(setting.color,col.color)+'"></label>':'')+'<label>Ссылка HTTP(S)<input '+attr('url')+' value="'+escapeHtml(setting.url || '')+'" placeholder="Необязательно"></label><label class="se-check"><input type="checkbox" '+attr('jiraSync')+' '+(setting.jiraSync?'checked':'')+'> Показывать статус задачи Jira</label>'+(setting.jiraSync?'<label>Вид статуса<select '+attr('statusStyle')+'><option value="text" '+((setting.statusStyle || 'text')==='text'?'selected':'')+'>Текст</option><option value="jira" '+(setting.statusStyle==='jira'?'selected':'')+'>Бейдж: цвет Jira</option><option value="neutral" '+(setting.statusStyle==='neutral'?'selected':'')+'>Бейдж: нейтральный</option></select></label>':'')+'</div>';}).join('');}
        if(!table.gridColumns || row.highlight)fields+=weightedField(table.gridColumns?'Прежнее выделение второго столбца':'Выделение в конце строки',attr('highlight'),row.highlight || '',attr('highlightWeight'),row.highlightWeight,false,700);
        const color=validColor(row.highlightColor,'#AEFF65');
        if(!table.gridColumns || row.highlight)fields+='<div class="se-color-row"><label>Цвет выделения<select '+attr('highlightColorMode')+'><option value="inherit" '+((row.highlightColorMode || (row.highlightColor?'explicit':'inherit'))==='inherit'?'selected':'')+'>По теме</option><option value="explicit" '+((row.highlightColorMode || (row.highlightColor?'explicit':'inherit'))==='explicit'?'selected':'')+'>Свой цвет</option></select></label>'+((row.highlightColorMode || (row.highlightColor?'explicit':'inherit'))==='explicit'?'<label>Готовый цвет<select '+attr('highlightColor')+'>'+colorOptions(color)+'</select></label><label>Свой<input type="color" '+attr('highlightColor')+' aria-label="Свой цвет выделения" value="'+color+'"></label>':'')+'</div>'+
          '<p class="se-hint se-error" role="status" data-se-table-color-warning="'+rowId+'" '+(tableColorWarning(item,row)?'':'hidden')+'>Цвет может быть плохо виден на фоне острова.</p>';
      }
      return '<details class="se-table-row" data-se-table-row="'+rowId+'"'+open+'><summary>'+escapeHtml(summary)+'</summary>'+fields+
        '<div class="se-actions"><button type="button" data-se-table-row-action="up" data-se-row-id="'+rowId+'" data-se-table-id="'+tableId+'" '+(index===0?'disabled':'')+' aria-label="Строку выше">↑ Выше</button>'+
        '<button type="button" data-se-table-row-action="down" data-se-row-id="'+rowId+'" data-se-table-id="'+tableId+'" '+(index===table.rows.length-1?'disabled':'')+' aria-label="Строку ниже">↓ Ниже</button>'+
        '<button type="button" class="se-delete" data-se-table-row-action="delete" data-se-row-id="'+rowId+'" data-se-table-id="'+tableId+'">Удалить строку</button></div></details>';
    }).join('');
    const columnEditor=table.gridColumns?'<div class="se-option-group"><strong>Столбцы и заголовки</strong>'+table.gridColumns.map((col,i)=>'<div class="se-table-column-row"><label>Заголовок столбца '+(i+1)+'<input data-se-table-column="title" data-se-column-index="'+i+'" data-se-table-id="'+tableId+'" value="'+escapeHtml(col.title)+'"></label><label>Вид столбца '+(i+1)+'<select data-se-table-column="type" data-se-column-index="'+i+'" data-se-table-id="'+tableId+'"><option value="text" '+(col.type==='text'?'selected':'')+'>Текст</option><option value="badge" '+(col.type==='badge'?'selected':'')+'>Бейдж</option><option value="link" '+(col.type==='link'?'selected':'')+'>Ссылка</option></select></label><label>Ширина, % <input type="number" min="1" max="100" data-se-table-column="width" data-se-column-index="'+i+'" data-se-table-id="'+tableId+'" value="'+tableColumnWidth(table.gridColumns,i)+'" aria-label="Ширина столбца '+(i+1)+'"></label><div class="se-column-move"><button type="button" data-se-table-column-move="left" data-se-column-index="'+i+'" data-se-table-id="'+tableId+'" '+(i===0?'disabled':'')+' aria-label="Столбец '+(i+1)+' левее">←</button><button type="button" data-se-table-column-move="right" data-se-column-index="'+i+'" data-se-table-id="'+tableId+'" '+(i===table.gridColumns.length-1?'disabled':'')+' aria-label="Столбец '+(i+1)+' правее">→</button></div>'+(col.type==='badge'?'<label>Цвет по умолчанию '+(i+1)+'<input type="color" data-se-table-column="color" data-se-column-index="'+i+'" data-se-table-id="'+tableId+'" value="'+col.color+'"></label>':'')+'</div>').join('')+'<div class="se-actions"><button type="button" data-se-action="table-add-column" data-se-table-id="'+tableId+'" '+(table.gridColumns.length>=6?'disabled':'')+'>+ Столбец</button>'+(table.gridColumns.length>2?'<button type="button" data-se-action="table-remove-column" data-se-table-id="'+tableId+'">Удалить последний столбец</button>':'')+'</div><p class="se-hint" data-se-table-width-sum="'+tableId+'" role="status">'+escapeHtml(tableWidthMessage(table.gridColumns))+'</p><p class="se-hint">Перемещайте столбцы стрелками; данные и настройки переместятся вместе с ними. Чтобы удалить столбец, сначала очистите его значения.</p></div>':'<label>Расположение<select data-se-table-layout data-se-table-id="'+tableId+'" aria-label="Расположение таблицы"><option value="single" '+(table.layout==='single'?'selected':'')+'>Одна пара колонок</option><option value="double" '+(table.layout==='double'?'selected':'')+'>Две пары колонок</option></select></label><p class="se-hint">В каждой паре — номер и текст. В двух парах пункты идут сверху вниз слева, затем справа.</p><button type="button" data-se-action="table-enable-columns" data-se-table-id="'+tableId+'">Настроить столбцы и заголовки</button>';
    return '<details class="se-table-row" data-se-table="'+tableId+'" data-se-table-key="'+escapeHtml(tableKey)+'" '+(tableOpen?'open':'')+'><summary>Таблица '+(tableIndex+1)+' · '+table.rows.length+' строк</summary>'+(table.gridColumns?'<button type="button" data-se-action="table-modal-open" data-se-table-id="'+tableId+'">Открыть редактор таблицы</button>':'')+columnEditor+rows+
      '<details class="se-paste"><summary>Вставить таблицу из Excel</summary><p class="se-hint">Скопируйте ячейки и вставьте сюда через Ctrl+V. Строки добавятся к существующим.</p><textarea data-se-table-paste="'+tableId+'" rows="4" placeholder="Вставьте ячейки таблицы">'+escapeHtml(analyticsPasteDrafts.get(item.id+"|table|"+table.id) || '')+'</textarea><label class="se-check"><input type="checkbox" data-se-table-paste-header="'+tableId+'"> Первая строка — заголовки</label><button type="button" data-se-action="table-paste" data-se-table-id="'+tableId+'">Добавить строки</button></details>'+
      '<div class="se-actions"><button type="button" data-se-action="table-add-item" data-se-table-id="'+tableId+'">+ Пункт</button><button type="button" data-se-action="table-add-section" data-se-table-id="'+tableId+'">+ Раздел</button></div>'+
      '<div class="se-actions"><button type="button" data-se-table-action="up" data-se-table-id="'+tableId+'" '+(tableIndex===0?'disabled':'')+'>↑ Выше</button><button type="button" data-se-table-action="down" data-se-table-id="'+tableId+'" '+(tableIndex===tables.length-1?'disabled':'')+'>↓ Ниже</button><button type="button" class="se-delete" data-se-action="delete-table" data-se-table-id="'+tableId+'">Удалить таблицу</button></div></details>';
    }).join('');
    return disclosure(item,'table','Таблицы',tables.length+' таблиц',content+'<button type="button" data-se-action="add-table">+ Добавить таблицу</button>');
  }
  function badgeEditor(item) {
    const badges=item.badges || [];
    const html=badges.map((b,index)=>{
      const id=escapeHtml(b.id),attr=key=>'data-se-badge="'+key+'" data-se-badge-id="'+id+'"';
      let fields='<label class="se-check"><input type="checkbox" '+attr('enabled')+' '+(b.enabled?'checked':'')+'> Показывать бейдж</label>';
      if(b.enabled){
        fields+=weightedField('Название статуса',attr('text'),b.text,attr('textWeight'),b.textWeight);
        fields+='<div class="se-color-row"><label>Цвет бейджа<select '+attr('colorMode')+'><option value="inherit" '+(b.colorMode==='inherit'?'selected':'')+'>По теме</option><option value="explicit" '+(b.colorMode!=='inherit'?'selected':'')+'>Свой цвет</option></select></label>'+(b.colorMode==='inherit'?'':'<label>Готовый цвет<select '+attr('color')+'>'+colorOptions(b.color)+'</select></label><label>Свой<input type="color" '+attr('color')+' value="'+validColor(b.color,'#2559F6')+'" aria-label="Свой цвет бейджа"></label>')+'</div>'+
          '<label>Положение<select '+attr('position')+'><option value="top" '+((b.position || 'top')==='top'?'selected':'')+'>Сверху</option><option value="bottom" '+(b.position==='bottom'?'selected':'')+'>Снизу</option></select></label>'+
          '<label class="se-check"><input type="checkbox" '+attr('compound')+' '+(b.compound?'checked':'')+'> Добавить строку срока</label>';
        if(b.compound)fields+=weightedField('Срок',attr('due'),b.due,attr('dueWeight'),b.dueWeight);
      }
      const summary=b.enabled?(b.text || 'Без названия')+' · '+(b.position==='bottom'?'снизу':'сверху'):'Выключен';
      return '<details class="se-table-row" data-se-badge-item="'+id+'" '+(activeBadgeId===b.id?'open':'')+'><summary draggable="true" data-se-drag-entity="'+id+'" data-se-drag-kind="badge" title="Перетащите бейдж">'+escapeHtml(summary)+'</summary>'+fields+
        '<div class="se-actions"><button type="button" data-se-badge-action="up" data-se-badge-id="'+id+'" '+(index===0?'disabled':'')+'>↑ Выше</button><button type="button" data-se-badge-action="down" data-se-badge-id="'+id+'" '+(index===badges.length-1?'disabled':'')+'>↓ Ниже</button><button type="button" class="se-delete" data-se-badge-action="delete" data-se-badge-id="'+id+'">Удалить бейдж</button></div></details>';
    }).join('');
    return disclosure(item,'badge','Бейджи',badges.length+' · показано '+badges.filter(value=>value.enabled).length,'<button type="button" data-se-action="add-badge-section">+ Добавить бейдж</button>'+(html || '<p class="se-hint">Бейджей пока нет.</p>'));
  }
  // Read only from this Jira origin; never send issue keys or credentials to a linked external host.
  function jiraIssueKey(raw,origin) {
    try {const url=new URL(String(raw || ''));if(url.origin!==origin || url.username || url.password || !['http:','https:'].includes(url.protocol))return '';
      const match=url.pathname.match(/^\/browse\/([A-Za-z][A-Za-z0-9_]*-\d+)\/?$/i);return match?match[1].toUpperCase():'';
    } catch(error){return '';}
  }
  function jiraTaskKey(task,links,origin) {
    if(!task || task.statusVisible===false || task.jiraSync!==true)return '';
    const linked=task.linkId?links.get(task.linkId):null;
    if(task.linkId && (!linked || actualLinkType(linked)!=='jira'))return '';
    return jiraIssueKey(linked?linked.url:task.url,origin);
  }
  function collectJiraTasks(source,origin) {
    const keys=new Set();let invalid=0,enabled=0;
    for(const slide of source.slides){const links=new Map();function collectLinks(list){for(const node of list){for(const link of node.links || [])links.set(link.id,link);if(node.type==='group')collectLinks(node.children || []);}}slide.document.columns.forEach(collectLinks);
      function collectTasks(list){for(const node of list){for(const link of node.links || [])if(link.jiraSync===true && link.statusVisible!==false && actualLinkType(link)==='jira'){enabled++;const key=jiraIssueKey(link.url,origin);if(key)keys.add(key);else invalid++;}for(const table of node.tables || (node.table?[node.table]:[]))for(const row of table.rows || [])for(const cell of row.cellSettings || []){if(cell?.jiraSync===true){enabled++;const key=jiraIssueKey(cell.url,origin);if(key)keys.add(key);else invalid++;}for(const link of cell?.links || [])if(link.jiraSync===true && link.statusVisible!==false && actualLinkType(link)==='jira'){enabled++;const key=jiraIssueKey(link.url,origin);if(key)keys.add(key);else invalid++;}}for(const task of node.tasks || [])if(task.jiraSync===true && task.statusVisible!==false){enabled++;const key=jiraTaskKey(task,links,origin);if(key)keys.add(key);else invalid++;}if(node.type==='group')collectTasks(node.children || []);}}slide.document.columns.forEach(collectTasks);
    }return {keys:[...keys],invalid,enabled};
  }
  function jiraStatusColor(status) {
    const palette={'blue-gray':'#4A6785','medium-gray':'#707070','yellow':'#0052CC','green':'#AEFF65','blue':'#0052CC','red':'#DE350B'};
    for(const value of [status?.statusColor,status?.statusCategory?.colorName]){const raw=String(value || '').trim().toLowerCase();if(/^#[0-9a-f]{6}$/.test(raw))return raw;if(palette[raw])return palette[raw];}
    const category=status?.statusCategory,key=String(category?.key || '').trim().toLowerCase(),categoryColors={new:palette['blue-gray'],done:palette.green,indeterminate:palette.yellow,undefined:palette['medium-gray']};if(Object.hasOwn(categoryColors,key))return categoryColors[key];
    const ids={'1':palette['medium-gray'],'2':palette['blue-gray'],'3':palette.green,'4':palette.yellow};return ids[String(category?.id || '')] || '';
  }
  function refreshJiraStatuses(manual=false) {
    const serial=++jiraSyncSerial,origin=window.location.origin,{keys,invalid,enabled}=collectJiraTasks(deck,origin);
    if(!enabled){jiraSyncLastProblem=0;if(manual)setMessage('Нет задач или ссылок с включённой синхронизацией статуса Jira.');return Promise.resolve();}
    setMessage('Обновляем статусы из Jira…');
    const work=(async()=>{let cursor=0,failed=0,success=0,missingColor=0;const next=new Map(),statusDetails=new Map();
      async function detailColor(status){const id=String(status?.id || '');if(!/^\d+$/.test(id))return '';if(!statusDetails.has(id))statusDetails.set(id,(async()=>{const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);try{const response=await fetch('/rest/api/2/status/'+encodeURIComponent(id),{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'},signal:controller.signal});return response.ok?jiraStatusColor(await response.json()):'';}catch(error){return '';}finally{clearTimeout(timer);}})());return statusDetails.get(id);}
      async function worker(){while(cursor<keys.length){const key=keys[cursor++],controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
        try{const response=await fetch('/rest/api/2/issue/'+encodeURIComponent(key)+'?fields=status',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'},signal:controller.signal});if(!response.ok)throw new Error('HTTP '+response.status);const data=await response.json(),name=data?.fields?.status?.name;if(typeof name!=='string' || !name.trim())throw new Error('Статус отсутствует');const color=jiraStatusColor(data.fields.status) || await detailColor(data.fields.status);if(!color)missingColor++;next.set(key,{name:name.trim(),color});success++;}catch(error){failed++;}finally{clearTimeout(timer);}
      }}
      await Promise.all(Array.from({length:Math.min(6,keys.length)},worker));
      if(serial!==jiraSyncSerial)return;
      jiraStatuses.clear();for(const [key,value] of next)jiraStatuses.set(key,value);
      const problems=failed+invalid;jiraSyncLastProblem=problems;
      setMessage((problems?'Статусы Jira обновлены: '+success+'. Не удалось получить: '+problems+'. Для них используется введённый статус.':'Статусы Jira обновлены: '+success+'.')+(missingColor?' Jira не вернула цвет для '+missingColor+' статусов; используется ручной цвет.':''),problems || missingColor?'error':'info');
      if(container){refreshInspector();redraw();}
    })();jiraSyncPromise=work;work.finally(()=>{if(jiraSyncPromise===work)jiraSyncPromise=null;});return work;
  }
  function entityList(item,kind){return kind==='links' || kind==='tasks'?(item[kind] || []):kind==='activities'?(item.gantt?.activities || []):kind==='events'?(item.calendar?.events || []):[];}
  function allSlideLinks(){const result=[];function visit(list){for(const node of list){for(const link of node.links || [])result.push(link);if(node.type==='group')visit(node.children || []);}}doc.columns.forEach(visit);return result;}
  function entityFields(item,kind,entity,cellContext=null){
    const id=escapeHtml(entity.id),attr=key=>'data-se-entity-kind="'+kind+'" data-se-entity-id="'+id+'" data-se-entity-field="'+key+'"'+(cellContext?' data-se-cell-link-table="'+escapeHtml(cellContext.tableId)+'" data-se-cell-link-row="'+escapeHtml(cellContext.rowId)+'" data-se-cell-link-source="'+cellContext.source+'"':'');let html='';
    if(kind==='links'){
      const placement=linkPosition(entity),linkView=textOnlyLink(entity)?'text':entity.variant || 'prominent',statusMode=entity.statusColorMode || 'neutral',statusColor=validColor(entity.statusColor,'#2559F6'),composition=linkCompositionSetting(entity),merged=composition==='merged' || (composition==='auto' && placement!=='content');
      html+='<div class="se-option-group"><strong>Ссылка</strong><label>Тип ссылки<select '+attr('type')+'><option value="jira" '+(actualLinkType(entity)==='jira'?'selected':'')+'>Jira</option><option value="planner" '+(actualLinkType(entity)==='planner'?'selected':'')+'>Planner</option><option value="figma" '+(actualLinkType(entity)==='figma'?'selected':'')+'>Figma</option></select></label>';
      html+=weightedField('Название ссылки',attr('label'),entity.label,attr('labelWeight'),entity.labelWeight);
      if(entity.type==='jira' && linkView!=='text')html+='<label class="se-check"><input type="checkbox" '+attr('jiraIconOnly')+' '+(entity.jiraIconOnly?'checked':'')+'> Только иконка без надписи</label><label>Иконка<select '+attr('jiraIcon')+'><option value="jira" '+(entity.jiraIcon!=='issue'?'selected':'')+'>Jira</option><option value="issue" '+(entity.jiraIcon==='issue'?'selected':'')+'>Тип задачи</option></select></label><label>Как показывать название Jira<select '+attr('jiraTitle')+'><option value="outside" '+((entity.jiraTitle || 'outside')==='outside'?'selected':'')+'>Рядом с меткой</option><option value="inside" '+(entity.jiraTitle==='inside'?'selected':'')+'>Внутри метки</option></select></label>';
      html+='<div class="se-link-row"><label>Адрес HTTP(S)<input '+attr('url')+' value="'+escapeHtml(entity.url || '')+'" placeholder="https://…"></label><button type="button" data-se-action="'+(cellContext?'open-cell-link':'open-entity')+'" data-se-entity-kind="links" data-se-entity-id="'+id+'" '+(cellContext?'data-se-cell-link-table="'+escapeHtml(cellContext.tableId)+'" data-se-cell-link-row="'+escapeHtml(cellContext.rowId)+'" data-se-cell-link-source="'+cellContext.source+'"':'')+' aria-label="Открыть ссылку">Открыть</button></div></div>';
      html+='<div class="se-option-group"><strong>Отображение</strong><label>Расположение ссылки<select '+attr('placement')+'><option value="content" '+(placement==='content'?'selected':'')+'>В содержимом</option><option value="top" '+(placement==='top'?'selected':'')+'>Рядом с верхними бейджами</option><option value="bottom" '+(placement==='bottom'?'selected':'')+'>Рядом с нижними бейджами</option></select></label><div class="se-inline-selects"><label>Вид ссылки<select '+attr('variant')+'><option value="prominent" '+(linkView==='prominent'?'selected':'')+'>Обычная</option><option value="compact" '+(linkView==='compact'?'selected':'')+'>Компактная</option><option value="text" '+(linkView==='text'?'selected':'')+'>Только текст</option></select></label><label>Оформление<select '+attr('appearance')+'><option value="color" '+((entity.appearance || 'color')==='color'?'selected':'')+'>Цветное</option><option value="neutral" '+(entity.appearance==='neutral'?'selected':'')+'>Нейтральное</option></select></label></div></div>';
      html+='<div class="se-option-group"><strong>Статус</strong><label class="se-check"><input type="checkbox" '+attr('statusVisible')+' '+(entity.statusVisible!==false?'checked':'')+'> Показывать статус этой ссылки</label>';
      if(entity.statusVisible!==false){
        if(actualLinkType(entity)==='jira')html+='<label class="se-check"><input type="checkbox" '+attr('jiraSync')+' '+(entity.jiraSync===true?'checked':'')+'> Синхронизировать статус и цвет с Jira</label><p class="se-hint">Статус и цвет читаются из задачи Jira; при ошибке используются введённые значения.</p>';
        html+=weightedField('Статус ссылки',attr('status'),entity.status || '',attr('statusWeight'),entity.statusWeight);
        if(linkView!=='text')html+='<label>Название и статус<select '+attr('linkComposition')+'><option value="auto" '+(composition==='auto'?'selected':'')+'>По расположению (как раньше)</option><option value="merged" '+(composition==='merged'?'selected':'')+'>В одном блоке</option><option value="separate" '+(composition==='separate'?'selected':'')+'>Раздельно</option></select></label>';
        if(merged && linkView!=='text')html+='<p class="se-hint">В общем блоке статус использует цвет ссылки. Отдельный цвет применяется в раздельном виде.</p>';
        if(!merged && placement==='content' && linkView!=='text' && (item.linksLayout || 'vertical')==='vertical')html+='<label>Положение статуса<select '+attr('statusPlacement')+'><option value="inline" '+((entity.statusPlacement || 'inline')==='inline'?'selected':'')+'>Рядом с названием</option><option value="right" '+(entity.statusPlacement==='right'?'selected':'')+'>У правого края</option></select></label>';
        html+='<div class="se-color-row"><label>Цвет статуса<select '+attr('statusColorMode')+'><option value="inherit" '+(statusMode==='inherit'?'selected':'')+'>По теме</option><option value="neutral" '+(statusMode==='neutral'?'selected':'')+'>Нейтральный</option><option value="explicit" '+(statusMode==='explicit'?'selected':'')+'>Свой цвет</option></select></label>';
        if(statusMode==='explicit')html+='<label>Готовый цвет<select '+attr('statusColor')+'>'+colorOptions(statusColor)+'</select></label><label>Свой<input type="color" '+attr('statusColor')+' value="'+statusColor+'" aria-label="Свой цвет статуса ссылки"></label>';
        html+='</div>';
      }
      html+='</div>';
    }else if(kind==='tasks'){
      html+='<div class="se-option-group"><strong>Задача</strong>';
      html+=weightedField('Название задачи',attr('label'),entity.label,attr('labelWeight'),entity.labelWeight);
      html+='<label>Описание задачи (необязательно)<textarea '+attr('description')+' rows="2" maxlength="4000">'+escapeHtml(entity.description || '')+'</textarea></label>';
      html+='<label>Расположение содержимого<select '+attr('contentLayout')+'><option value="vertical" '+((entity.contentLayout || 'vertical')==='vertical'?'selected':'')+'>Вертикально</option><option value="horizontal" '+(entity.contentLayout==='horizontal'?'selected':'')+'>Горизонтально</option></select></label><label class="se-check"><input type="checkbox" '+attr('showNumber')+' '+(entity.showNumber!==false?'checked':'')+'> Показывать номер этой задачи</label></div>';
      html+='<div class="se-option-group"><strong>Статус</strong><label class="se-check"><input type="checkbox" '+attr('statusVisible')+' '+(entity.statusVisible!==false?'checked':'')+'> Показывать статус задачи</label>';
      if(entity.statusVisible!==false){
      html+=weightedField('Статус задачи',attr('status'),entity.status,attr('statusWeight'),entity.statusWeight);
      const taskShape=taskStatusShape(entity),taskColorMode=entity.colorMode || (entity.color?'explicit':'inherit');
      html+='<label>Вид статуса<select '+attr('statusShape')+'><option value="dot" '+(taskShape==='dot'?'selected':'')+'>Точка</option><option value="badge" '+(taskShape==='badge'?'selected':'')+'>Бейдж</option></select></label><div class="se-color-row"><label>Цвет статуса<select '+attr('colorMode')+'><option value="inherit" '+(taskColorMode==='inherit'?'selected':'')+'>По теме</option><option value="explicit" '+(taskColorMode==='explicit'?'selected':'')+'>Свой цвет</option></select></label>';
      if(taskColorMode==='explicit')html+='<label>Готовый цвет<select '+attr('color')+'>'+colorOptions(validColor(entity.color,'#2559F6'))+'</select></label><label>Свой<input type="color" '+attr('color')+' value="'+validColor(entity.color,'#2559F6')+'" aria-label="Свой цвет статуса задачи"></label>';
      html+='</div>';
      }
      html+='</div><div class="se-option-group"><strong>Ссылка задачи</strong><div class="se-link-row"><label>Связанная ссылка<select '+attr('linkId')+'><option value="">Свой адрес или без ссылки</option>'+allSlideLinks().map(link=>'<option value="'+escapeHtml(link.id)+'" '+(entity.linkId===link.id?'selected':'')+'>'+escapeHtml((actualLinkType(link)==='figma'?'Figma: ':actualLinkType(link)==='planner'?'Planner: ':'Jira: ')+(link.label || 'Без названия'))+'</option>').join('')+(entity.linkId && !allSlideLinks().some(link=>link.id===entity.linkId)?'<option value="'+escapeHtml(entity.linkId)+'" selected>Связь не найдена</option>':'')+'</select></label>';
      if(entity.linkId)html+='<button type="button" data-se-action="open-entity" data-se-entity-kind="tasks" data-se-entity-id="'+id+'" aria-label="Открыть ссылку задачи">Открыть</button>';
      html+='</div>';
      if(!entity.linkId)html+='<div class="se-link-row"><label>Свой адрес HTTP(S)<input '+attr('url')+' value="'+escapeHtml(entity.url || '')+'" placeholder="Необязательно"></label><button type="button" data-se-action="open-entity" data-se-entity-kind="tasks" data-se-entity-id="'+id+'" aria-label="Открыть ссылку задачи">Открыть</button></div>';
      if(entity.statusVisible!==false)html+='<label class="se-check"><input type="checkbox" '+attr('jiraSync')+' '+(entity.jiraSync===true?'checked':'')+'> Синхронизировать статус с Jira</label><p class="se-hint">Статус и цвет его категории читаются из Jira. Если цвет недоступен, сохраняется выбранный вручную; при ошибке используется введённый статус.</p>';
      html+='</div>';
    }else{
      html+=weightedField(kind==='events'?'Название события':'Название активности',attr('label'),entity.label,attr('labelWeight'),entity.labelWeight);
      const entityColor=validColor(entity.color,'#2559F6'),entityColorMode=entity.colorMode || (entity.color?'explicit':'inherit');
      html+='<label>Начало<input type="text" inputmode="numeric" placeholder="ГГГГ-ММ-ДД" '+attr('start')+' value="'+escapeHtml(entity.start || '')+'"></label><label>Окончание'+(kind==='events'?' (необязательно)':'')+'<input type="text" inputmode="numeric" placeholder="ГГГГ-ММ-ДД" '+attr('end')+' value="'+escapeHtml(entity.end || '')+'"></label><div class="se-color-row"><label>Цвет<select '+attr('colorMode')+'><option value="inherit" '+(entityColorMode==='inherit'?'selected':'')+'>По теме</option><option value="explicit" '+(entityColorMode==='explicit'?'selected':'')+'>Свой цвет</option></select></label>';
      if(entityColorMode==='explicit')html+='<label>Готовый цвет<select '+attr('color')+'>'+colorOptions(entityColor)+'</select></label><label>Свой<input type="color" '+attr('color')+' value="'+entityColor+'" aria-label="Свой цвет '+(kind==='events'?'события':'активности')+'"></label>';
      html+='</div>';
      if(kind==='events')html+='<label>Толщина строки дат<select '+attr('dateWeight')+' aria-label="Толщина дат события">'+weightOptions(entity.dateWeight ?? item.calendar?.axisWeight,400)+'</select></label>';
    }
    return html;
  }
  function entityRows(item,kind){
    const values=entityList(item,kind),names={links:'ссылку',tasks:'задачу',activities:'активность',events:'событие'};
    return values.map((value,index)=>{const id=escapeHtml(value.id),name=value.label || 'Без названия';return '<details class="se-table-row" data-se-entity="'+id+'" '+(activeEntityId===value.id?'open':'')+'><summary '+(['links','tasks'].includes(kind)?'draggable="true" data-se-drag-entity="'+id+'" data-se-drag-kind="'+kind+'" title="Перетащите элемент"':'')+'>'+escapeHtml(name)+'</summary>'+entityFields(item,kind,value)+'<div class="se-actions"><button type="button" data-se-entity-action="up" data-se-entity-kind="'+kind+'" data-se-entity-id="'+id+'" '+(index===0?'disabled':'')+'>↑ Выше</button><button type="button" data-se-entity-action="down" data-se-entity-kind="'+kind+'" data-se-entity-id="'+id+'" '+(index===values.length-1?'disabled':'')+'>↓ Ниже</button><button type="button" class="se-delete" data-se-entity-action="delete" data-se-entity-kind="'+kind+'" data-se-entity-id="'+id+'">Удалить '+names[kind]+'</button></div></details>';}).join('');
  }
  function entityEditor(item,kind){
    const names={links:['Ссылки Jira / Planner / Figma','+ Добавить ссылку'],tasks:['Статусы задач','+ Добавить задачу']},name=names[kind];
    const layout=kind==='links'?'<label>Расположение ссылок<select data-se-field="linksLayout"><option value="vertical" '+((item.linksLayout || 'vertical')==='vertical'?'selected':'')+'>Вертикально</option><option value="horizontal" '+(item.linksLayout==='horizontal'?'selected':'')+'>Горизонтально</option></select></label>':'';
    const groupKey=kind==='links'?'linksGroup':'tasksGroup',groupValue=item[groupKey] || 'separate';
    const group='<label>Оформление списка<select data-se-field="'+groupKey+'"><option value="separate" '+(groupValue==='separate'?'selected':'')+'>Отдельные элементы</option><option value="grouped" '+(groupValue==='grouped'?'selected':'')+'>Общий блок с разделителями</option></select></label>';
    return disclosure(item,kind,name[0],entityList(item,kind).length+' шт.',layout+group+entityRows(item,kind)+'<button type="button" data-se-action="add-'+(kind==='links'?'link':'task')+'">'+name[1]+'</button>');
  }
  const analyticsPasteDrafts=new Map();
  function analyticsRows(data){return String(data || '').replace(/\r/g,'').split('\n').map(line=>line.split(line.includes('\t')?'\t':';'));}
  function analyticsGrid(item,kind){
    const value=item[kind],all=analyticsRows(value.data),id=escapeHtml(item.id),limit=kind==='chart'?60:24,columns=kind==='chart'?Math.max(2,...all.map(row=>row.length)):3;
    const table='<div class="se-data-scroll"><table class="se-data-grid"><tbody>'+all.map((row,r)=>'<tr>'+Array.from({length:Math.min(columns,kind==='chart'?9:3)},(_,c)=>'<td><input data-se-viz-cell="'+r+':'+c+'" maxlength="120" data-se-viz-kind="'+kind+'" value="'+escapeHtml(row[c] || '')+'" aria-label="'+escapeHtml(kind==='chart'?(r===0?(c===0?'Название оси':'Ряд '+c):(c===0?'Подпись точки '+r:'Точка '+r+', ряд '+c)):['Название показателя','Значение','Пояснение'][c])+'"></td>').join('')+(kind==='metrics'?'<td><div class="se-metric-color"><select data-se-viz-metric-color="'+r+'" data-se-viz-kind="metrics" aria-label="Цвет показателя '+(r+1)+'"><option value="">По теме</option>'+colorOptions(value.colors?.[r] || '#AEFF65',!!value.colors?.[r])+'</select><input type="color" data-se-viz-metric-color="'+r+'" data-se-viz-kind="metrics" value="'+escapeHtml(value.colors?.[r] || '#AEFF65')+'" aria-label="Свой цвет показателя '+(r+1)+'"></div></td>':'')+'<td><button type="button" data-se-viz-action="remove-row" data-se-viz-kind="'+kind+'" data-se-viz-index="'+r+'" '+(kind==='chart' && r===0?'disabled':'')+' aria-label="Удалить строку">×</button></td></tr>').join('')+'</tbody></table></div>';
    const controls='<div class="se-actions"><button type="button" data-se-viz-action="add-row" data-se-viz-kind="'+kind+'" '+(all.length>=(kind==='chart'?limit+1:limit)?'disabled':'')+'>+ Строка</button>'+(kind==='chart'?'<button type="button" data-se-viz-action="add-column" data-se-viz-kind="chart" '+(columns>=9?'disabled':'')+'>+ Ряд</button>'+(columns>2?'<button type="button" data-se-viz-action="remove-column" data-se-viz-kind="chart">Удалить последний ряд</button>':''):'')+'</div>';
    const draft=analyticsPasteDrafts.get(item.id+'|'+kind) || '';
    return table+controls+'<details class="se-paste"><summary>Вставить таблицу</summary><p class="se-hint">Скопируйте ячейки из таблицы и вставьте сюда. Колонки разделяются табуляцией или точкой с запятой.</p><textarea data-se-viz-paste="'+kind+'" rows="4" placeholder="'+(kind==='chart'?'Период;Ряд 1':'Название;Значение;Пояснение')+'">'+escapeHtml(draft)+'</textarea><button type="button" data-se-viz-action="apply-paste" data-se-viz-kind="'+kind+'">Заменить данные таблицы</button></details>';
  }
  function analyticsEditor(item,kind){
    const names={chart:'График',metrics:'Блок показателей',kpi:'KPI-карточка'},v=item[kind],title=names[kind];
    if(!v)return disclosure(item,kind,title,'Не добавлен','<button type="button" data-se-action="add-'+kind+'">+ Добавить '+title.toLowerCase()+'</button>');
    const attr=key=>'data-se-viz-kind="'+kind+'" data-se-viz-field="'+key+'"';let html='';
    if(kind==='chart'){
      html+='<label>Название графика<input data-se-field="title" value="'+escapeHtml(item.title || '')+'" placeholder="Без названия"></label><label>Примечание<textarea '+attr('note')+' rows="3" maxlength="1000">'+escapeHtml(v.note || '')+'</textarea></label><label>Расположение примечания<select '+attr('notePosition')+'><option value="bottom" '+(v.notePosition!=='top'?'selected':'')+'>Под графиком</option><option value="top" '+(v.notePosition==='top'?'selected':'')+'>Над графиком</option></select></label>';
      html+='<label>Тип графика<select '+attr('type')+'><option value="line" '+(v.type==='line'?'selected':'')+'>Линия</option><option value="bar" '+(v.type==='bar'?'selected':'')+'>Столбцы</option></select></label><p class="se-hint">Первый столбец — подписи оси X, остальные — ряды. Можно вводить числа и проценты, например 6,74%. Пустое значение создаёт пропуск.</p>'+analyticsGrid(item,kind);
      const head=analyticsRows(v.data)[0] || [],colors=['#AEFF65','#6A9CFC','#A989EF','#FA0F55','#FFCA56','#48D7B3'];
      html+='<div class="se-series-settings"><strong>Оформление рядов</strong>'+head.slice(1,9).map((name,i)=>'<div class="se-series-row"><span title="'+escapeHtml(name || 'Ряд '+(i+1))+'">'+escapeHtml(name || 'Ряд '+(i+1))+'</span><label>Цвет<input type="color" data-se-viz-color="'+i+'" data-se-viz-kind="chart" value="'+escapeHtml(v.colors[i] || colors[i%colors.length])+'" aria-label="Цвет ряда '+(i+1)+'"></label>'+(v.type==='line'?'<label>Толщина<select data-se-viz-series-width="'+i+'" data-se-viz-kind="chart" aria-label="Толщина линии ряда '+(i+1)+'">'+[1,2,3,4].map(n=>'<option value="'+n+'" '+((v.widths?.[i] || 2)===n?'selected':'')+'>'+n+'</option>').join('')+'</select></label>'+(v.markers?'<label class="se-check"><input type="checkbox" data-se-viz-series-marker="'+i+'" data-se-viz-kind="chart" '+(v.seriesMarkers?.[i]!==false?'checked':'')+'> Точки</label>':''):'')+'</div>').join('')+'</div>';
      if(v.type==='line')html+='<label class="se-check"><input type="checkbox" '+attr('smooth')+' '+(v.smooth?'checked':'')+'> Плавная линия</label><label class="se-check"><input type="checkbox" '+attr('markers')+' '+(v.markers?'checked':'')+'> Маркеры точек</label>';
      html+='<div class="se-inline-selects"><label>Высота<select '+attr('height')+'>'+[[190,'Компактная'],[260,'Средняя'],[320,'Большая'],[380,'Максимальная']].map(([n,label])=>'<option value="'+n+'" '+(Number(v.height)===n?'selected':'')+'>'+label+'</option>').join('')+'</select></label><label>Метки значений<select '+attr('labels')+'>'+[['none','Скрыты'],['all','Все'],['last','Последние']].map(([key,label])=>'<option value="'+key+'" '+(v.labels===key?'selected':'')+'>'+label+'</option>').join('')+'</select></label></div>';
      html+='<label>Легенда<select '+attr('legend')+'>'+[['bottom','Снизу'],['top','Сверху'],['left','Слева'],['right','Справа'],['none','Скрыта']].map(([key,label])=>'<option value="'+key+'" '+(v.legend===key?'selected':'')+'>'+label+'</option>').join('')+'</select></label><label class="se-check"><input type="checkbox" '+attr('grid')+' '+(v.grid?'checked':'')+'> Показывать сетку</label>';
      html+='<div class="se-inline-selects"><label class="se-check"><input type="checkbox" '+attr('showX')+' '+(v.showX?'checked':'')+'> Ось X</label><label class="se-check"><input type="checkbox" '+attr('showY')+' '+(v.showY?'checked':'')+'> Ось Y</label></div>';
      if(v.showX)html+='<div class="se-inline-selects"><label>Ось X<select '+attr('xAxis')+'><option value="bottom" '+(v.xAxis==='bottom'?'selected':'')+'>Снизу</option><option value="top" '+(v.xAxis==='top'?'selected':'')+'>Сверху</option></select></label><label>Название оси X<input '+attr('xTitle')+' value="'+escapeHtml(v.xTitle)+'"></label></div>';
      if(v.showY)html+='<div class="se-inline-selects"><label>Ось Y<select '+attr('yAxis')+'><option value="left" '+(v.yAxis==='left'?'selected':'')+'>Слева</option><option value="right" '+(v.yAxis==='right'?'selected':'')+'>Справа</option></select></label><label>Название оси Y<input '+attr('yTitle')+' value="'+escapeHtml(v.yTitle)+'"></label></div>';
      html+='<div class="se-inline-selects"><label>Минимум Y<input '+attr('min')+' value="'+escapeHtml(v.min)+'" placeholder="Авто"></label><label>Максимум Y<input '+attr('max')+' value="'+escapeHtml(v.max)+'" placeholder="Авто"></label></div>';
    }else if(kind==='metrics'){
      html+='<label>Название карточки<input data-se-field="title" value="'+escapeHtml(item.title || '')+'" placeholder="Без названия"></label>';
      html+='<p class="se-hint">Название, значение и необязательное пояснение каждого показателя.</p>'+analyticsGrid(item,kind)+'<label>Колонки<select '+attr('columns')+'>'+[1,2,3,4,5,6].map(n=>'<option value="'+n+'" '+(Number(v.columns)===n?'selected':'')+'>'+n+'</option>').join('')+'</select></label><label class="se-check"><input type="checkbox" '+attr('dividers')+' '+(v.dividers?'checked':'')+'> Разделители</label>';
    }else{
      html+=weightedField('Заголовок карточки','data-se-field="title"',item.title,'data-se-field="titleWeight"',item.titleWeight,false,700)+'<label>Описание карточки<textarea data-se-field="body" rows="2">'+escapeHtml(item.body || '')+'</textarea></label><label>Толщина описания<select data-se-field="bodyWeight">'+weightOptions(item.bodyWeight,400)+'</select></label>';
      html+='<div class="se-inline-selects"><label>Значение<input maxlength="1000" '+attr('value')+' value="'+escapeHtml(v.value)+'"></label><label>Единица<input maxlength="1000" '+attr('unit')+' value="'+escapeHtml(v.unit)+'" placeholder="%, тыс."></label></div><label>Изменение<input maxlength="1000" '+attr('delta')+' value="'+escapeHtml(v.delta)+'" placeholder="Необязательно"></label>';
      if(v.delta)html+='<div class="se-inline-selects"><label>Направление<select '+attr('trend')+'>'+[['up','Вверх'],['down','Вниз'],['neutral','Без стрелки']].map(([key,label])=>'<option value="'+key+'" '+(v.trend===key?'selected':'')+'>'+label+'</option>').join('')+'</select></label><label>Оценка<select '+attr('sentiment')+'>'+[['positive','Хорошо'],['negative','Плохо'],['neutral','Нейтрально']].map(([key,label])=>'<option value="'+key+'" '+(v.sentiment===key?'selected':'')+'>'+label+'</option>').join('')+'</select></label></div>';
      html+='<div class="se-option-group"><strong>Сравнение с предыдущим периодом</strong><div class="se-inline-selects"><label>Предыдущее значение<input maxlength="1000" '+attr('previous')+' value="'+escapeHtml(v.previous)+'" placeholder="Необязательно"></label><label>Его период<input maxlength="1000" '+attr('period')+' value="'+escapeHtml(v.period)+'" placeholder="Необязательно"></label></div></div><label>Примечание<textarea maxlength="1000" '+attr('note')+' rows="2">'+escapeHtml(v.note)+'</textarea></label>'+(v.note?'<label>Расположение примечания<select '+attr('notePosition')+'>'+[['auto','Автоматически'],['side','Справа от заголовка'],['below','Под описанием'],['bottom','Внизу карточки']].map(([key,label])=>'<option value="'+key+'" '+((v.notePosition || 'auto')===key?'selected':'')+'>'+label+'</option>').join('')+'</select></label><p class="se-hint">В узкой карточке примечание переносится под описание.</p>':'');
    }
    html+='<button type="button" class="se-delete" data-se-action="delete-'+kind+'">Удалить '+title.toLowerCase()+'</button>';
    return disclosure(item,kind,title,'Добавлен',html);
  }

  function planEditor(item,kind){
    const plan=item[kind],isCalendar=kind==='calendar';
    if(!plan)return disclosure(item,kind,isCalendar?'Календарь':'Гант','Не добавлен','<button type="button" data-se-action="add-'+kind+'">+ Добавить '+(isCalendar?'календарь':'Гант')+'</button>');
    const attr=key=>'data-se-plan="'+kind+'" data-se-plan-field="'+key+'"';
    let html=weightedField('Название',attr('title'),plan.title || '',attr('titleWeight'),plan.titleWeight,false,700);
    html+='<label>Толщина шкалы и периода<select '+attr('axisWeight')+' aria-label="Толщина шкалы и периода">'+weightOptions(plan.axisWeight)+'</select></label>';
    if(isCalendar){
      html+='<label>Период<select '+attr('mode')+'><option value="week" '+(plan.mode==='week'?'selected':'')+'>Неделя</option><option value="month" '+(plan.mode==='month'?'selected':'')+'>Месяц</option><option value="quarter" '+(plan.mode==='quarter'?'selected':'')+'>Квартал Q1–Q4</option><option value="three-months" '+(plan.mode==='three-months'?'selected':'')+'>Три месяца подряд</option></select></label>';
      if(plan.mode==='week')html+='<label>Дата недели<input type="text" inputmode="numeric" placeholder="ГГГГ-ММ-ДД" '+attr('weekStart')+' value="'+escapeHtml(plan.weekStart || '')+'"></label>';
      else{
        html+='<label>Год<input type="number" min="1" max="9999" '+attr('year')+' value="'+escapeHtml(plan.year)+'"></label>';
        if(plan.mode==='quarter')html+='<label>Квартал<select '+attr('quarter')+'>'+[1,2,3,4].map(n=>'<option value="'+n+'" '+(Number(plan.quarter)===n?'selected':'')+'>Q'+n+'</option>').join('')+'</select></label>';
        else html+='<label>Месяц<select '+attr('month')+'>'+['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'].map((name,i)=>'<option value="'+(i+1)+'" '+(Number(plan.month)===i+1?'selected':'')+'>'+name+'</option>').join('')+'</select></label>';
      }
      const calendarView=calendarViewSetting(plan);
      html+='<label>Вид событий<select '+attr('calendarView')+'><option value="compact" '+(calendarView.view==='compact'?'selected':'')+'>На датах</option><option value="bands" '+(calendarView.view==='bands'?'selected':'')+'>Полосы под датами</option></select></label><label>Столбцы легенды<select '+attr('calendarLegendColumns')+'>'+[1,2,3].map(n=>'<option value="'+n+'" '+(calendarView.legendColumns===n?'selected':'')+'>'+n+'</option>').join('')+'</select></label>';
      html+='<label>Толщина легенды<select '+attr('legendWeight')+' aria-label="Толщина легенды">'+weightOptions(plan.legendWeight)+'</select></label>'+entityRows(item,'events')+'<button type="button" data-se-action="add-event">+ Добавить событие</button>';
    }else{
      html+='<label>Начало периода<input type="text" inputmode="numeric" placeholder="ГГГГ-ММ-ДД" '+attr('start')+' value="'+escapeHtml(plan.start || '')+'"></label><label>Конец периода<input type="text" inputmode="numeric" placeholder="ГГГГ-ММ-ДД" '+attr('end')+' value="'+escapeHtml(plan.end || '')+'"></label>'+entityRows(item,'activities')+'<button type="button" data-se-action="add-activity">+ Добавить активность</button>';
    }
    html+='<p class="se-hint">Данные задаются вручную; синхронизации с внешними сервисами нет.</p><button type="button" class="se-delete" data-se-action="delete-'+kind+'">Удалить '+(isCalendar?'календарь':'Гант')+'</button>';
    return disclosure(item,kind,isCalendar?'Календарь':'Гант',isCalendar?'Период: '+({week:'неделя',month:'месяц',quarter:'квартал','three-months':'три месяца подряд'})[plan.mode]:'Активностей: '+plan.activities.length,html);
  }
  function inspector() {
    if(!selected)return '<div class="se-hint se-empty">Выберите элемент на слайде или в списке слоёв. Здесь появятся его настройки.</div>';
    if(selected==='title'){
      let html=weightedField('Основной заголовок','data-se-doc="title"',doc.title,'data-se-doc="titleWeight"',doc.titleWeight,false,700);
      if(doc.template==='cover'){
        const value=effectiveCoverPosition(doc),draft=coverPositionDrafts.get(coverPositionDraftKey(deck.activeId)),invalid=draft!==undefined;
        html+='<div class="se-section se-cover-position" role="group" aria-labelledby="se-cover-position-label"><strong id="se-cover-position-label">Положение заголовка</strong>'+
          '<div class="se-actions">'+[[0,'Сверху'],[50,'По центру'],[100,'Снизу']].map(([n,label])=>'<button type="button" data-se-cover-position-preset="'+n+'" aria-pressed="'+(value===n)+'" class="'+(value===n?'is-active':'')+'">'+label+'</button>').join('')+'</div>'+
          '<div class="se-cover-position-controls"><label>Положение, ползунок<input type="range" min="0" max="100" step="1" value="'+value+'" data-se-cover-position-range aria-describedby="se-cover-position-help"></label>'+
          '<label>Точно, %<input type="text" inputmode="numeric" value="'+escapeHtml(invalid?draft:String(value))+'" data-se-cover-position-number aria-invalid="'+invalid+'" aria-describedby="se-cover-position-help se-cover-position-error"></label></div>'+
          '<p id="se-cover-position-help" class="se-hint">50% — середина доступной области. Её границы зависят от заполненных спикеров и даты. Подзаголовок движется вместе с заголовком.</p>'+
          '<p id="se-cover-position-error" class="se-error" role="alert" '+(invalid?'':'hidden')+'>Укажите целое число от 0 до 100. Последнее корректное положение сохранено.</p></div>';
      }
      return html;
    }
    if(selected==='section'){
      const parts=sectionParts(doc);
      return weightedField('Подразделение','data-se-doc="section"',parts.section,'data-se-doc="sectionWeight"',doc.sectionWeight,false,700)+
        weightedField('Подсистема','data-se-doc="subsystem"',parts.subsystem,'data-se-doc="subsystemWeight"',doc.subsystemWeight ?? doc.sectionWeight,true,400);
    }
    if(['coverSubtitle','coverSpeakers','coverDate'].includes(selected)){
      const names={coverSubtitle:'Подзаголовок',coverSpeakers:'Спикеры',coverDate:'Дата'},key=selected;
      let html=weightedField(names[key],'data-se-doc="'+key+'"',doc[key] || '','data-se-doc="'+key+'Weight"',doc[key+'Weight'],key==='coverSpeakers');
      if(key==='coverSpeakers')html+='<label>Описание первого спикера<textarea data-se-doc="coverSpeakerDescription" rows="2">'+escapeHtml(doc.coverSpeakerDescription || '')+'</textarea></label>';
      if(key==='coverSpeakers')html+='<div class="se-section"><strong>Аватар спикера</strong><p class="se-hint">PNG, JPEG или WebP до 1 МБ. Изображение обрезается по кругу.</p><div class="se-file"><input class="se-file-input" id="se-cover-avatar" type="file" accept="image/png,image/jpeg,image/webp" data-se-cover-avatar><label class="se-file-button" for="se-cover-avatar">'+(doc.coverAvatar?'Заменить аватар':'Загрузить аватар')+'</label><span>'+escapeHtml(doc.coverAvatarName || 'Файл не выбран')+'</span></div>'+(doc.coverAvatar?'<button type="button" data-se-action="remove-cover-avatar">Убрать аватар</button>':'')+'</div>';
      if(key==='coverSpeakers'){
        html+=(doc.coverExtraSpeakers || []).map((person,index)=>{const id=escapeHtml(person.id),fileId='se-speaker-avatar-'+id;return '<div class="se-table-row"><strong>Спикер '+(index+2)+'</strong><label>Имя<input data-se-speaker="name" data-se-speaker-id="'+id+'" value="'+escapeHtml(person.name)+'"></label><label>Описание<textarea data-se-speaker="description" data-se-speaker-id="'+id+'" rows="2">'+escapeHtml(person.description)+'</textarea></label><div class="se-file"><input class="se-file-input" type="file" accept="image/png,image/jpeg,image/webp" id="'+fileId+'" data-se-speaker-avatar="'+id+'"><label class="se-file-button" for="'+fileId+'">'+(person.avatar?'Заменить аватар':'Загрузить аватар')+'</label><span>'+escapeHtml(person.avatarName || 'Файл не выбран')+'</span></div>'+(person.avatar?'<button type="button" data-se-action="remove-speaker-avatar" data-se-speaker-id="'+id+'">Убрать аватар</button>':'')+' <button type="button" data-se-action="remove-speaker" data-se-speaker-id="'+id+'">Удалить спикера</button></div>';}).join('');
        html+='<button type="button" data-se-action="add-speaker" '+((doc.coverExtraSpeakers || []).length>=5?'disabled':'')+'>+ Добавить спикера</button><p class="se-hint">До шести спикеров на титульном слайде.</p>';
      }
      return html;
    }
    const found=find(selected);if(!found)return '';
    const item=found.item,isGroup=item.type==='group';
    const canPlan=['island','card','calendar'].includes(item.type),canAnalytics=['island','card'].includes(item.type);
    if((inspectorTab==='planning' && !canPlan) || (inspectorTab==='analytics' && !canAnalytics))inspectorTab='basic';
    const tabs=[['basic','Основное'],['content','Содержимое'],...(canAnalytics?[['analytics','Графики и KPI']]:[]),...(canPlan?[['planning','Планирование']]:[])];
    let html='<div class="se-inspector-tabs" role="tablist" aria-label="Разделы свойств">'+tabs.map(([id,label])=>'<button type="button" role="tab" aria-selected="'+(inspectorTab===id)+'" data-se-inspector-tab="'+id+'" class="'+(inspectorTab===id?'is-active':'')+'">'+label+'</button>').join('')+'</div><div role="tabpanel" '+(inspectorTab==='basic'?'':'hidden')+'>'+weightedField(isGroup?'Название группы':'Заголовок','data-se-field="title"',item.title,'data-se-field="titleWeight"',item.titleWeight,false,700);
    if(item.type!=='accent') {
      const current=validColor(item.titleColor,'#ffffff').toUpperCase();
      html+='<label>Цвет заголовка<select data-se-field="titleColor"><option value="" '+(!item.titleColor?'selected':'')+'>По теме</option><option value="#FFFFFF" '+(item.titleColor && current==='#FFFFFF'?'selected':'')+'>Белый</option><option value="#AEFF65" '+(item.titleColor && current==='#AEFF65'?'selected':'')+'>Зелёный</option></select></label>';
    }
    html+=weightedField(isGroup?'Описание группы':'Описание','data-se-field="body"',item.body,'data-se-field="bodyWeight"',item.bodyWeight,true);
    if(['island','card'].includes(item.type)){
      const bgMode=item.backgroundColorMode || (item.backgroundColor?'explicit':'inherit'),bg=validColor(item.backgroundColor,'#0C0E10');
      html+='<div class="se-color-row"><label>Цвет острова<select data-se-field="backgroundColorMode"><option value="inherit" '+(bgMode==='inherit'?'selected':'')+'>По теме</option><option value="explicit" '+(bgMode==='explicit'?'selected':'')+'>Свой цвет</option></select></label>'+(bgMode==='explicit'?'<label>Готовый цвет<select data-se-field="backgroundColor">'+colorOptions(bg)+'</select></label><label>Свой<input type="color" data-se-field="backgroundColor" aria-label="Свой цвет острова" value="'+bg+'"></label>':'')+'</div>';
    }
    if(item.type==='accent') html+='<div class="se-color-row"><label>Цвет шапки<select data-se-field="colorMode"><option value="inherit" '+(item.colorMode==='inherit'?'selected':'')+'>По теме</option><option value="explicit" '+(item.colorMode!=='inherit'?'selected':'')+'>Свой цвет</option></select></label>'+(item.colorMode==='inherit'?'':'<label>Готовый цвет<select data-se-field="color">'+colorOptions(item.color)+'</select></label><label>Свой<input type="color" data-se-field="color" aria-label="Свой цвет шапки" value="'+validColor(item.color,'#AEFF65')+'"></label>')+'</div>';
    html+='<div class="se-section"><label>Цветовая тема<select data-se-field="themeMode"><option value="inherit" '+((item.themeMode || 'inherit')==='inherit'?'selected':'')+'>Наследовать</option><option value="auto" '+(item.themeMode==='auto'?'selected':'')+'>Авто / стандартная</option><option value="custom" '+(item.themeMode==='custom'?'selected':'')+'>Своя тема</option></select></label>'+(item.themeMode==='custom'?'<label>Выбранная тема<select data-se-field="themePalette">'+[['blue','Синяя'],['violet','Фиолетовая'],['green','Зелёная'],['graphite','Графитовая']].map(([value,label])=>'<option value="'+value+'" '+((item.themePalette || 'blue')===value?'selected':'')+'>'+label+'</option>').join('')+'</select></label>':'')+'<p class="se-hint">Явные цвета элементов сохраняются при смене темы.</p></div>';
    if(isGroup) html+='<label>Положение названия<select data-se-field="titlePosition"><option value="inside" '+((item.titlePosition || 'inside')==='inside'?'selected':'')+'>Внутри группы</option><option value="top" '+(item.titlePosition==='top'?'selected':'')+'>Снаружи сверху</option><option value="bottom" '+(item.titlePosition==='bottom'?'selected':'')+'>Снаружи снизу</option></select></label><div class="se-section"><label>Колонки внутри группы<select data-se-field="innerColumns">'+[1,2,3].map(n=>'<option value="'+n+'" '+(Number(item.innerColumns || 1)===n?'selected':'')+'>'+n+' '+(n===1?'колонка':'колонки')+'</option>').join('')+'</select></label>'+(Number(item.innerColumns || 1)>1?'<label>Пропорции колонок<select data-se-field="innerRatio">'+groupRatios(Number(item.innerColumns)).map(([key,label])=>'<option value="'+key+'" '+((item.innerRatio || 'equal')===key?'selected':'')+'>'+label+'</option>').join('')+'</select></label>':'')+
      '<div class="se-actions"><button type="button" data-se-action="add-island">+ Остров</button><button type="button" data-se-action="add-group-child">+ Группа</button><button type="button" data-se-action="add-chart-child">+ График</button><button type="button" data-se-action="add-metrics-child">+ Показатели</button><button type="button" data-se-action="add-kpi-child">+ KPI</button></div></div>';
    html+='<p class="se-hint">Перетащите элемент в списке слоёв или на слайде. Отпустите на середине группы, чтобы вложить; у края — чтобы изменить порядок.</p><div class="se-actions"><button type="button" data-se-action="up" '+(found.index===0?'disabled':'')+' aria-label="Переместить выше">↑ Выше</button><button type="button" data-se-action="down" '+(found.index===found.list.length-1?'disabled':'')+' aria-label="Переместить ниже">↓ Ниже</button></div>';
    const destinations=moveDestinations(found);html+='<label>Переместить элемент<select data-se-move-destination><option value="">Выберите место</option><optgroup label="Колонки слайда">'+doc.columns.map((_,i)=>'<option value="column:'+i+'" '+(!found.parent && i===found.column?'disabled':'')+'>Колонка '+(i+1)+'</option>').join('')+'</optgroup>'+(destinations.length?'<optgroup label="Группы">'+destinations.map(option=>'<option value="'+escapeHtml(option.value)+'">'+escapeHtml(option.label)+'</option>').join('')+'</optgroup>':'')+'</select></label><p class="se-hint">Элемент и его содержимое сохранятся; унаследованная тема может измениться.</p>';
    html+='<div class="se-actions"><button type="button" data-se-action="duplicate-item">Дублировать '+escapeHtml(isGroup?'группу':item.type==='island' || item.type==='card'?'остров':'элемент')+'</button><button type="button" class="se-delete" data-se-action="delete">Удалить '+escapeHtml(isGroup?'группу':'элемент')+'</button></div>';
    html+='</div><div role="tabpanel" '+(inspectorTab==='content'?'':'hidden')+'>';
    html+=badgeEditor(item);
    if(!isGroup) {
      let imageHtml='<p class="se-hint">PNG, JPEG или WebP до 1 МБ</p><div class="se-file"><input class="se-file-input" id="se-image-file" type="file" accept="image/png,image/jpeg,image/webp" data-se-image><label class="se-file-button" for="se-image-file">'+(item.image?'Заменить изображение':'Загрузить изображение')+'</label><span>'+escapeHtml(item.imageName || 'Файл не выбран')+'</span></div>';
      if(item.image){
        const mode=item.imageMode || 'inline';
        imageHtml+='<label>Размещение изображения<select data-se-field="imageMode"><option value="inline" '+(mode==='inline'?'selected':'')+'>Внутри элемента</option><option value="cover" '+(mode==='cover'?'selected':'')+'>Заполнить весь остров</option><option value="contain" '+(mode==='contain'?'selected':'')+'>Показать целиком</option></select></label>';
        if(mode!=='inline')imageHtml+='<p class="se-hint">'+(mode==='cover'?'Края могут обрезаться без искажения пропорций.':'Изображение целиком; возможны поля.')+'</p>'+
          '<label>Затемнение<select data-se-field="imageShade">'+[0,30,60,80].map(n=>'<option value="'+n+'" '+(Number(item.imageShade ?? 60)===n?'selected':'')+'>'+n+'%</option>').join('')+'</select></label>';
        imageHtml+='<button type="button" data-se-action="remove-image">Убрать изображение</button>';
      }
      html+=disclosure(item,'image','Изображение',item.image?(item.imageName || 'Добавлено'):'Не добавлено',imageHtml);
    }
    if(item.type==='island' || item.type==='card')html+=tableEditor(item);
    if(item.type==='island' || item.type==='card')html+=entityEditor(item,'links')+entityEditor(item,'tasks');
    html+='</div>';
    if(canAnalytics)html+='<div role="tabpanel" '+(inspectorTab==='analytics'?'':'hidden')+'>'+analyticsEditor(item,'chart')+analyticsEditor(item,'metrics')+analyticsEditor(item,'kpi')+'</div>';
    if(canPlan){html+='<div role="tabpanel" '+(inspectorTab==='planning'?'':'hidden')+'>';if(item.type==='island' || item.type==='card')html+=planEditor(item,'gantt')+planEditor(item,'calendar');if(item.type==='calendar')html+=planEditor(item,'calendar');html+='</div>';}
    return html;
  }
  function sharedMarkup(){
    const rows=sharedList.map(entry=>'<button type="button" data-se-shared-action="open" data-se-shared-id="'+escapeHtml(entry.id)+'">'+escapeHtml(entry.name)+' · '+entry.slides.length+' слайдов</button>').join(' ');
    const actions=shared?'<strong>Общая: '+escapeHtml(shared.name)+'</strong> <span>'+(sharedClient?.selected?'Редактируете вы':shared.lock?'Занят: '+escapeHtml(shared.lock.owner):'Просмотр')+'</span> <button type="button" data-se-shared-action="'+(sharedClient?.selected?'release':'acquire')+'">'+(sharedClient?.selected?'Завершить редактирование':'Редактировать слайд')+'</button> <button type="button" data-se-shared-action="duplicate">Дублировать слайд</button> <button type="button" data-se-shared-action="leave">К локальным презентациям</button>':'<button type="button" data-se-shared-action="connect">Общие презентации</button> <button type="button" data-se-shared-action="configure">Адрес сервера</button>';
    const draft=shared && (sharedClient?.draft(shared.id,deck.activeId) || (sharedError && shared.failedDocument?{document:shared.failedDocument}:null));
    return '<div class="se-message">'+actions+(sharedPanel?'<p>'+rows+'</p><button type="button" data-se-shared-action="publish">Создать общую из текущей</button> <button type="button" data-se-shared-action="refresh">Обновить список</button>':'')+(sharedError?'<p class="se-error">'+escapeHtml(sharedError)+'</p>':'')+(draft?'<p>Есть несохранённая локальная копия слайда.</p><button type="button" data-se-shared-action="download-draft">Скачать локальную копию</button> <button type="button" data-se-shared-action="discard-draft">Удалить локальную копию</button>':'')+'</div>';
  }
  async function sharedRefresh(){sharedList=await sharedClient.list();if(shared){const remote=sharedList.find(v=>v.id===shared.id);if(!remote)throw Error('Презентация не найдена');const current=deck.activeId;for(const slide of remote.slides){const local=deck.slides.find(v=>v.id===slide.id);if(local && sharedClient.selected?.slideId===slide.id)slide.document=local.document;}deck.slides=remote.slides;deck.activeId=deck.slides.some(v=>v.id===current)?current:deck.slides[0].id;doc=deck.slides.find(v=>v.id===deck.activeId).document;shared.lock=remote.slides.find(v=>v.id===deck.activeId)?.lock || null;shared.revision=remote.revision;}}
  async function sharedAction(action,id){
    if(sharedBusy)return;sharedBusy=true;
    try{
      if(action==='configure'){const value=window.prompt('Адрес сервера совместных презентаций',localStorage.getItem('fcrm.collaboration.url') || '');if(!value)return;const url=new URL(value);if(url.protocol!=='https:' && !(url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname)))throw Error('Укажите HTTPS-адрес сервера');localStorage.setItem('fcrm.collaboration.url',url.origin);sharedClient=null;sharedList=[];sharedPanel=false;}
      if(action==='connect'){const value=localStorage.getItem('fcrm.collaboration.url') || window.prompt('Адрес сервера совместных презентаций', '');if(!value)return;const url=new URL(value);if(url.protocol!=='https:' && !(url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname)))throw Error('Укажите HTTPS-адрес сервера');const response=await fetch('/rest/api/2/myself',{credentials:'same-origin',headers:{Accept:'application/json'}});if(!response.ok)throw Error('Не удалось определить пользователя Jira');const user=await response.json();if(!user.name)throw Error('Jira не вернула логин');sharedClient=new CollaborationClient({baseUrl:url.origin,user:String(user.name)});localStorage.setItem('fcrm.collaboration.url',url.origin);await sharedRefresh();sharedPanel=true;}
      if(action==='refresh')await sharedRefresh();
      if(action==='export-pdf' || action==='export-pptx'){await sharedClient.queue;await sharedRefresh();shared.exportReady=true;render();container.querySelector('[data-se-action="'+action.slice(7)+'"]')?.click();shared.exportReady=false;return;}
      if(action==='publish'){const name=window.prompt('Название общей презентации',presentations.find(v=>v.id===activePresentationId)?.name || 'Презентация');if(!name)return;await sharedClient.create(name,deck.slides.map(slide=>slide.document));await sharedRefresh();}
      if(action==='open'){if(sharedClient.selected)throw Error('Сначала завершите редактирование');const remote=sharedList.find(v=>v.id===id);if(!remote || !remote.slides.length)throw Error('Презентация не найдена');if(!shared){if(writing || localRevision>savedRevision || conflict || saveFailed || source236Checking || source237Checking || legacyChecking || corrupt || source236Blocked || source237Blocked || legacyCheckBlocked)throw Error('Дождитесь сохранения и проверки локальной презентации');sharedLocal={deck,doc,selected,activeTableRow};}shared={id:remote.id,name:remote.name,revision:remote.revision,status:'Общая презентация'};deck={schema:3,activeId:remote.slides[0].id,slides:remote.slides};doc=deck.slides[0].document;selected=null;await sharedRefresh();}
      if(action==='acquire'){if(sharedClient.draft(shared.id,deck.activeId))throw Error('Для этого слайда есть несохранённая локальная копия. Скачайте или удалите её перед редактированием.');const slide=await sharedClient.acquire(shared.id,deck.activeId);doc=slide.document;deck.slides.find(v=>v.id===deck.activeId).document=doc;shared.lock=slide.lock;shared.status='Вы редактируете слайд';}
      if(action==='release'){await sharedClient.release();await sharedRefresh();shared.status='Просмотр';}
      if(action==='slide-add' || action==='slide-cover'){const copy=await sharedClient.request('/add-slide',{deckId:shared.id,afterId:deck.activeId,document:newDoc(action==='slide-cover'?'cover':'content')});await sharedRefresh();if(!sharedClient.selected){deck.activeId=copy.id;doc=deck.slides.find(v=>v.id===copy.id).document;}slideManagerOpen=false;}
      if(action==='slide-delete'){if(sharedClient.selected)throw Error('Сначала завершите редактирование слайда');if(!window.confirm('Удалить слайд из общей презентации?'))return;await sharedClient.request('/remove-slide',{deckId:shared.id,slideId:deck.activeId});await sharedRefresh();slideManagerOpen=false;}
      if(action==='slide-up' || action==='slide-down'){const index=deck.slides.findIndex(v=>v.id===deck.activeId),before=action==='slide-up'?deck.slides[index-1]?.id:deck.slides[index+2]?.id || null;if((action==='slide-up' && index<=0)||(action==='slide-down' && index>=deck.slides.length-1))return;await sharedClient.request('/reorder',{deckId:shared.id,slideId:deck.activeId,beforeId:before,revision:shared.revision});await sharedRefresh();}
      if(action==='duplicate'){const copy=await sharedClient.duplicate(shared.id,deck.activeId);await sharedRefresh();if(!sharedClient.selected){deck.activeId=copy.id;doc=deck.slides.find(v=>v.id===copy.id).document;}slideManagerOpen=false;}
      if(action==='discard-draft'){if(sharedClient.selected)throw Error('Сначала завершите редактирование');if(!window.confirm('Удалить локальную копию? Это действие нельзя отменить.'))return;localStorage.removeItem(sharedClient.draftKey(shared.id,deck.activeId));}
      if(action==='download-draft'){const draft=sharedClient.draft(shared.id,deck.activeId) || (shared.failedDocument?{document:shared.failedDocument}:null);if(draft)saveFile(new Blob([JSON.stringify({format:'fcrm-slide-deck-backup-v3',deck:{schema:3,activeId:deck.activeId,slides:[{id:deck.activeId,document:draft.document}]}},null,2)],{type:'application/json'}),'fcrm-unsaved-slide.json');}
      if(action==='leave'){if(sharedClient.selected && !sharedError)await sharedClient.release();if(sharedError && !window.confirm('Несохранённые правки могут быть потеряны. Скачайте копию перед выходом. Выйти?'))return;({deck,doc,selected,activeTableRow}=sharedLocal);shared=null;sharedLocal=null;sharedError='';sharedClient=null;sharedPanel=false;slideManagerOpen=false;}
      if(shared && action!=='download-draft')sharedError='';render();
    }catch(error){setMessage(error.message,'error');}finally{sharedBusy=false;}
  }
  function slideList() {
    const activeIndex=deck.slides.findIndex(slide=>slide.id===deck.activeId);
    const items=deck.slides.map((slide,index)=>'<button type="button" draggable="true" data-se-slide="'+escapeHtml(slide.id)+'" class="se-slide '+(slide.id===deck.activeId?'is-active':'')+'" aria-pressed="'+(slide.id===deck.activeId)+'" title="'+escapeHtml(slide.document.title || 'Без названия')+'"><span class="se-slide-number">'+(index+1)+'</span><span><strong>'+escapeHtml(slide.document.title || 'Без названия')+'</strong><small>'+(shared && slide.lock?'Занят: '+escapeHtml(slide.lock.owner):slide.document.template==='cover'?'Титульный':'Содержательный')+'</small></span></button>').join('');
    const manager=slideManagerOpen && !pendingConfirm?'<div class="se-modal-backdrop"><div class="se-modal se-slide-manager" role="dialog" aria-modal="true" aria-labelledby="se-slide-manager-title"><h3 id="se-slide-manager-title">Управление слайдами</h3>'+(presentations.length>1?'<label>Презентация<select data-se-presentation aria-label="Выбрать презентацию">'+presentations.map(item=>'<option value="'+escapeHtml(item.id)+'" '+(item.id===activePresentationId?'selected':'')+'>'+escapeHtml(item.name)+'</option>').join('')+'</select></label>':'')+'<p class="se-hint">Текущий слайд: '+(activeIndex+1)+' из '+deck.slides.length+'</p><div class="se-actions"><button type="button" data-se-action="slide-add">+ Слайд</button><button type="button" data-se-action="slide-cover">+ Титульный</button><button type="button" data-se-action="slide-up" '+(activeIndex<=0?'disabled':'')+'>↑ Выше</button><button type="button" data-se-action="slide-down" '+(activeIndex<0 || activeIndex===deck.slides.length-1?'disabled':'')+'>↓ Ниже</button><button type="button" data-se-action="slide-copy">Дублировать</button><button type="button" class="se-delete" data-se-action="slide-delete" '+(deck.slides.length===1?'disabled':'')+'>Удалить</button></div><div class="se-actions se-backup-actions"><button type="button" data-se-action="export-backup">Скачать копию</button><button type="button" data-se-action="import-backup">Загрузить копию</button></div><p class="se-hint">Копия содержит все презентации.</p><input type="file" data-se-import accept="application/json,.json" hidden><div class="se-actions"><button type="button" data-se-action="close-slide-manager">Готово</button></div></div></div>':'';
    return '<div class="se-deck"><strong>Слайды <span>'+deck.slides.length+'</span></strong><div class="se-deck-list" role="region" tabindex="0" aria-label="Слайды; прокрутите по горизонтали">'+items+'</div><button type="button" data-se-action="open-slide-manager">Управление слайдами</button></div>'+manager;
  }
  function focusSelector(element) {
    if(!element || !container?.contains(element))return '';
    if(element.matches('button[data-se-select]'))return (element.classList.contains('se-layer')?'.se-left-scroll button.se-layer':'.se-problem')+'[data-se-select="'+CSS.escape(element.dataset.seSelect)+'"]';
    if(element.tagName==='SUMMARY') {
      const row=element.closest('[data-se-table-row]');
      if(row)return 'details[data-se-table-row="'+CSS.escape(row.dataset.seTableRow)+'"] > summary';
      const badge=element.closest('[data-se-badge-item]');
      if(badge)return 'details[data-se-badge-item="'+CSS.escape(badge.dataset.seBadgeItem)+'"] > summary';
      const entity=element.closest('[data-se-entity]');
      if(entity)return 'details[data-se-entity="'+CSS.escape(entity.dataset.seEntity)+'"] > summary';
      const table=element.closest('[data-se-table]');
      if(table)return 'details[data-se-table="'+CSS.escape(table.dataset.seTable)+'"] > summary';
      const section=element.closest('[data-se-details]');
      return section?'details[data-se-section-key="'+CSS.escape(section.dataset.seSectionKey)+'"] > summary':'';
    }
    const names=['data-se-action','data-se-layout','data-se-select','data-se-slide','data-se-doc','data-se-field','data-se-badge',
      'data-se-badge-id','data-se-badge-action','data-se-entity-kind','data-se-entity-id','data-se-entity-field','data-se-entity-action','data-se-plan','data-se-plan-field','data-se-preview-link','data-se-table-column','data-se-table-setting','data-se-cell-link-table','data-se-cell-link-row','data-se-cell-link-source','data-se-modal-cell','data-se-modal-panel','data-se-modal-row','data-se-column-index','data-se-table-cell','data-se-table-row-field','data-se-row-id','data-se-table-id','data-se-table-row-action','data-se-table-action','data-se-table-layout','data-se-move-column','data-se-move-destination','data-se-column-align','data-se-layout-select','data-se-column-ratio','data-se-image','data-se-cover-avatar','data-se-speaker','data-se-speaker-id','data-se-speaker-avatar','data-se-import','data-se-add-type','data-se-add-column','data-se-presentation','data-se-cover-position-number','data-se-cover-position-range','data-se-cover-position-preset','data-se-viz-kind','data-se-viz-field','data-se-viz-cell','data-se-viz-color','data-se-viz-metric-color','data-se-viz-series-width','data-se-viz-series-marker','data-se-viz-paste','data-se-viz-action','data-se-viz-index'];
    const attrs=names.filter(name=>element.hasAttribute(name));if(!attrs.length)return '';
    let result=element.tagName.toLowerCase();
    for(const name of attrs)result+='['+name+'="'+CSS.escape(element.getAttribute(name))+'"]';
    if(element.hasAttribute('type'))result+='[type="'+CSS.escape(element.getAttribute('type'))+'"]';
    return result;
  }
  function revealLayer(id) {
    if(!container || selected!==id)return;
    const left=container.querySelector('.se-left-scroll'),layer=left?.querySelector('.se-layer[data-se-select="'+CSS.escape(id)+'"]');
    if(!left || !layer)return;
    const bounds=left.getBoundingClientRect(),item=layer.getBoundingClientRect();
    if(item.top<bounds.top)left.scrollTop-=bounds.top-item.top;else if(item.bottom>bounds.bottom)left.scrollTop+=item.bottom-bounds.bottom;
  }
  function render() {
    if(!container)return;
    if(!ready){container.innerHTML='<div role="status" style="padding:20px">Загружаем презентацию…</div>';return;}
    const activeSlideIndex=deck.slides.findIndex(slide=>slide.id===deck.activeId);
    addColumn=Math.max(0,Math.min(addColumn,doc.columns.length-1));
    const oldTableModal=container.querySelector('.se-table-modal'),modalHadFocus=!!oldTableModal?.contains(document.activeElement);
    if(tableModal && oldTableModal){const grid=oldTableModal.querySelector('.se-data-scroll'),layout=oldTableModal.querySelector('.se-table-modal-layout'),main=oldTableModal.querySelector('.se-table-modal-main'),cell=oldTableModal.querySelector('.se-table-modal-cell'),paste=oldTableModal.querySelector('.se-paste');tableModal.view={modalTop:oldTableModal.scrollTop,layoutTop:layout?.scrollTop || 0,layoutLeft:layout?.scrollLeft || 0,mainTop:main?.scrollTop || 0,cellTop:cell?.scrollTop || 0,gridTop:grid?.scrollTop || 0,gridLeft:grid?.scrollLeft || 0,pasteOpen:!!paste?.open,pasteHeader:!!paste?.querySelector('[data-se-table-paste-header]')?.checked};}
    const wasFocused=container.contains(document.activeElement),previousFocus=focusSelector(document.activeElement);
    if(pendingConfirm && !container.querySelector('.se-modal') && previousFocus)confirmReturnFocus=previousFocus;
    const inspectorKey=deck.activeId+'|'+selected,selectionChanged=inspectorKey!==lastInspectorKey;
    const previousScroll=!selectionChanged?(container.querySelector('.se-inspector-body')?.scrollTop || 0):0;
    const leftScroll=container.querySelector('.se-left-scroll')?.scrollTop || 0;lastInspectorKey=inspectorKey;
    const rootScrollTop=container.scrollTop,rootScrollLeft=container.scrollLeft,deckScroll=container.querySelector('.se-deck-list')?.scrollLeft || 0;
    const toolbarScroll=container.querySelector('.se-toolbar-main')?.scrollLeft || 0;
    const actionScroll=container.querySelector('.se-element-actions')?.scrollLeft || 0;
    const widthScroll=container.querySelector('.se-inspector-width')?.scrollLeft || 0;
    const foundContext=find(selected);
    const layoutOptions=[['1','1 колонка'],['2','2 колонки'],['3','3 колонки']].map(([id,label])=>'<option value="'+id+'" '+((doc.layout==='2-asym'?'2':doc.layout)===id?'selected':'')+'>'+label+'</option>').join('');
    const foreignRatio=doc.layout==='2' && hasForeignColumnRatio(doc);
    const ratioSelector=doc.columns.length===2?'<select data-se-column-ratio aria-label="Пропорции двух колонок" title="'+(foreignRatio?'Неизвестное импортированное значение сохранено; применяется 50% / 50%. Выберите пропорцию.':'Пропорции двух колонок')+'">'+(doc.layout==='2-asym'?'<option value="legacy" selected disabled>Прежняя: узкая / широкая</option>':'')+(foreignRatio?'<option value="foreign" selected disabled>50% / 50% · исходная</option>':'')+[['half','50% / 50%'],['third','1/3 + 2/3'],['quarter','1/4 + 3/4']].map(([value,label])=>'<option value="'+value+'" '+(doc.layout==='2' && !foreignRatio && effectiveColumnRatio(doc)===value?'selected':'')+'>'+label+'</option>').join('')+'</select>':'';
    const columnSelectors=doc.columns.map((_,i)=>'<label>Колонка '+(i+1)+'<select data-se-column-align="'+i+'" aria-label="Размещение в колонке '+(i+1)+'" title="Растянуть последний элемент до нижней границы слайда"><option value="flow" '+((doc.columnAlignments?.[i] || 'flow')==='flow'?'selected':'')+'>'+(i+1)+': Обычное</option><option value="bottom" '+(doc.columnAlignments?.[i]==='bottom'?'selected':'')+'>'+(i+1)+': Растянуть</option></select></label>').join('');
    const addControls=doc.template==='cover'?'':'<div class="se-add-top"><label>Тип элемента<select data-se-add-type aria-label="Тип элемента">'+[['group','Группа'],['text','Текстовый блок'],['card','Остров'],['chart','График'],['metrics','Показатели'],['kpi','KPI-карточка'],['image','Изображение'],['calendar','Календарь']].map(([value,label])=>'<option value="'+value+'" '+(addType===value?'selected':'')+'>'+label+'</option>').join('')+'</select></label><label>Колонка<select data-se-add-column aria-label="Колонка">'+doc.columns.map((_,i)=>'<option value="'+i+'" '+(addColumn===i?'selected':'')+'>Колонка '+(i+1)+'</option>').join('')+'</select></label></div>';
    const zoomControls='<div class="se-toolbar-group se-zoom-controls" aria-label="Масштаб слайда"><strong>Масштаб</strong><button type="button" data-se-action="zoom-out" aria-label="Уменьшить масштаб" '+(canvasZoom<=1?'disabled':'')+'>−</button><span aria-live="polite">'+Math.round(canvasZoom*100)+'%</span><button type="button" data-se-action="zoom-in" aria-label="Увеличить масштаб" '+(canvasZoom>=3?'disabled':'')+'>+</button><button type="button" data-se-action="zoom-fit">Вписать</button></div>';
    container.innerHTML='<style>'+
      '#ozon-structure-root > [data-slide-editor-root]{flex:1 1 auto;min-height:0;min-width:0;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable}'+
      '#ozon-structure-root .se-app{font:13px/1.45 var(--ozon-font-sans,Arial,sans-serif);color:var(--ozon-fcrm-text,#14233a);background:var(--ozon-fcrm-raised,#f3f5f8);min-height:100%;padding:16px;box-sizing:border-box}'+
      '#ozon-structure-root .se-app *{box-sizing:border-box}#ozon-structure-root .se-app :is(button,input,select,textarea){font:inherit}'+
      '#ozon-structure-root .se-app button{cursor:pointer;border:1px solid var(--ozon-fcrm-border,#d5deea);background:var(--ozon-fcrm-surface,#fff);color:var(--ozon-fcrm-text,#24354a);border-radius:9px;padding:7px 10px;min-height:32px;line-height:1.3;transition:background-color .14s,border-color .14s,color .14s}'+
      '#ozon-structure-root .se-app button:hover:not(:disabled){background:var(--ozon-fcrm-hover,#eef4ff);border-color:var(--ozon-fcrm-link,#005bff)}'+
      '#ozon-structure-root .se-app button:disabled{opacity:.5;cursor:not-allowed}#ozon-structure-root .se-app :is(button,input,textarea,select,summary,[data-se-content-warnings]):focus-visible{outline:2px solid var(--ozon-fcrm-focus,#005bff);outline-offset:2px}'+
      '#ozon-structure-root .se-app button.is-active{background:var(--ozon-fcrm-accent-surface,#e8f0ff);color:var(--ozon-fcrm-link,#005bff);border-color:var(--ozon-fcrm-link,#96baff);font-weight:700}'+
      '#ozon-structure-root .se-app button[data-se-cover-position-preset][aria-pressed="true"]{background:#005bff;border-color:#005bff;color:#fff;font-weight:700}'+
      'html[data-ozon-fcrm-theme="dark"] #ozon-structure-root .se-app button[data-se-cover-position-preset][aria-pressed="true"]{background:#8bb4ff;border-color:#8bb4ff;color:#10161f}'+
      '#ozon-structure-root .se-app button.se-primary{background:var(--ozon-fcrm-link,#005bff);color:#fff;border-color:var(--ozon-fcrm-link,#005bff);font-weight:700;transition:none}'+
      '#ozon-structure-root .se-app button.se-primary:hover:not(:disabled){background:#0047cf;border-color:#0047cf;color:#fff}'+
      'html[data-ozon-fcrm-theme="dark"] #ozon-structure-root .se-app button.se-primary:not(:disabled){background:var(--ozon-fcrm-link,#8bb4ff);border-color:var(--ozon-fcrm-link,#8bb4ff);color:#10161f}'+
      'html[data-ozon-fcrm-theme="dark"] #ozon-structure-root .se-app button.se-primary:hover:not(:disabled){background:#a6c4ff;border-color:#a6c4ff;color:#10161f}'+
      '#ozon-structure-root .se-app button.se-primary:disabled{background:var(--ozon-fcrm-raised,#e9edf4);color:var(--ozon-fcrm-muted,#526274);border-color:var(--ozon-fcrm-border,#d5deea);opacity:1;cursor:not-allowed}'+
      '#ozon-structure-root .se-head{display:flex;align-items:center;justify-content:space-between;gap:8px 12px;flex-wrap:wrap;margin-bottom:8px}#ozon-structure-root .se-head-meta{display:flex;align-items:baseline;gap:4px 12px;flex-wrap:wrap;min-width:0}#ozon-structure-root .se-head h2{margin:0;font-size:16px;color:var(--ozon-fcrm-text,#14233a)}#ozon-structure-root .se-head-meta .se-hint{margin:0}#ozon-structure-root .se-hint{color:var(--ozon-fcrm-muted,#697a8c);font-size:12px;margin:4px 0}'+
      '#ozon-structure-root .se-table-column-row{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr) 64px 72px;gap:8px;align-items:end}#ozon-structure-root .se-column-move{display:flex;gap:3px;margin-bottom:12px}#ozon-structure-root .se-column-move button{padding:6px}#ozon-structure-root .se-table-column-row>label{min-width:0}#ozon-structure-root .se-table-column-row input:not([type=color]),#ozon-structure-root .se-table-column-row select{width:100%}#ozon-structure-root .se-data-scroll{overflow:auto;max-height:300px}#ozon-structure-root .se-data-grid{border-collapse:collapse;min-width:100%}#ozon-structure-root .se-data-grid td{padding:2px;min-width:92px}#ozon-structure-root .se-data-grid td:last-child{min-width:34px}#ozon-structure-root .se-data-grid input{width:100%;min-width:0;padding:6px;border:1px solid var(--ozon-fcrm-border,#ccd7e4);border-radius:6px;background:var(--ozon-fcrm-input,#fff);color:var(--ozon-fcrm-text,#17283d)}#ozon-structure-root .se-data-grid button{padding:4px 8px}#ozon-structure-root .se-metric-color{display:flex;align-items:center;gap:4px}#ozon-structure-root .se-metric-color select{min-width:100px}#ozon-structure-root .se-metric-color input[type=color]{width:32px;height:32px;padding:1px}#ozon-structure-root .se-series-settings{margin-top:10px}#ozon-structure-root .se-series-row{display:flex;align-items:end;gap:8px;overflow-x:auto}#ozon-structure-root .se-series-row>span{min-width:70px;max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-bottom:20px}#ozon-structure-root .se-series-row label{flex:none;font-size:11px}#ozon-structure-root .se-series-row input[type=color]{display:block;width:48px;height:32px}#ozon-structure-root .se-series-row select{min-width:65px}#ozon-structure-root .se-series-row label.se-check{white-space:nowrap;margin-bottom:20px}#ozon-structure-root .se-paste textarea{display:block;width:100%;margin:8px 0;background:var(--ozon-fcrm-input,#fff);color:var(--ozon-fcrm-text,#17283d);border:1px solid var(--ozon-fcrm-border,#ccd7e4);border-radius:6px;padding:8px}#ozon-structure-root .se-link-row{display:flex;align-items:end;gap:6px}#ozon-structure-root .se-link-row label{flex:1;min-width:0}#ozon-structure-root .se-link-row button{flex:none;margin-bottom:12px}#ozon-structure-root .se-inline-selects{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}#ozon-structure-root .se-color-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) 44px;align-items:end;gap:6px}#ozon-structure-root .se-color-row:has(>label:only-child){grid-template-columns:minmax(0,1fr)}#ozon-structure-root .se-color-row label{min-width:0}#ozon-structure-root .se-color-row input[type=color]{display:block;width:100%;height:34px;margin-top:5px;border:1px solid var(--ozon-fcrm-border,#ccd7e4);border-radius:8px;cursor:pointer}#ozon-structure-root .se-option-group{border-top:1px solid var(--ozon-fcrm-border,#d5deea);padding:10px 0;margin-top:8px}#ozon-structure-root .se-option-group>strong{font-size:12px}#ozon-structure-root .se-inspector-tabs{display:flex;gap:4px;overflow-x:auto;position:sticky;top:0;z-index:2;background:var(--ozon-fcrm-surface,#fff);padding:4px 0 8px}#ozon-structure-root .se-inspector-tabs button{white-space:nowrap;font-size:11px;padding:5px 7px}#ozon-structure-root .se-add-top select{width:auto;max-width:125px;min-height:32px}#ozon-structure-root .se-app.se-layers-hidden .se-columns{grid-template-columns:minmax(0,1fr) 8px var(--se-inspector-width,320px)}#ozon-structure-root .se-app.se-layers-hidden .se-layers{display:none}#ozon-structure-root .se-columns{display:grid;grid-template-columns:220px minmax(0,1fr) 8px var(--se-inspector-width,320px);gap:8px;align-items:start}#ozon-structure-root .se-panel{background:var(--ozon-fcrm-surface,#fff);border:1px solid var(--ozon-fcrm-border,#e1e7ef);border-radius:9px;padding:14px;min-width:0}#ozon-structure-root .se-panel h3{margin:0 0 10px;font-size:14px;color:var(--ozon-fcrm-text,#14233a)}'+
      '#ozon-structure-root .se-separator{width:8px;align-self:stretch;min-height:80px;cursor:col-resize;touch-action:none;border-radius:4px;background:var(--ozon-fcrm-border,#d5deea)}#ozon-structure-root .se-separator:focus-visible{outline:2px solid var(--ozon-fcrm-focus,#005bff);outline-offset:2px}'+
      '#ozon-structure-root .se-side{max-height:calc(100dvh - 185px);overflow:auto;scrollbar-width:thin}#ozon-structure-root .se-toolbar{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:12px}#ozon-structure-root .se-toolbar strong{margin-right:5px}'+
      '#ozon-structure-root .se-toolbar-main{display:flex;flex-wrap:nowrap;gap:8px;align-items:center;overflow-x:auto;overflow-y:hidden;white-space:nowrap;scrollbar-width:thin;scroll-padding-inline:6px;padding:4px 3px 7px;margin:-4px -3px 8px}#ozon-structure-root .se-toolbar-main>*{flex:0 0 auto}#ozon-structure-root .se-toolbar-group{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}#ozon-structure-root .se-toolbar-main label{display:inline-flex;align-items:center;gap:4px;margin:0;font-size:12px}#ozon-structure-root .se-toolbar-main label select{display:inline-block;width:auto;max-width:130px;margin:0;padding:5px 6px;min-height:32px}#ozon-structure-root .se-toolbar-main [data-se-column-align]{max-width:95px}#ozon-structure-root .se-zoom-controls{margin-left:auto;border-left:1px solid var(--ozon-fcrm-border,#d5deea);padding-left:8px}#ozon-structure-root .se-toolbar-main:focus-visible,#ozon-structure-root .se-element-actions:focus-visible,#ozon-structure-root .se-inspector-width:focus-visible{outline:2px solid var(--ozon-fcrm-focus,#005bff);outline-offset:-2px}'+
      '#ozon-structure-root .se-layers,#ozon-structure-root .se-inspector{display:flex;flex-direction:column;overflow:hidden}#ozon-structure-root .se-left-scroll,#ozon-structure-root .se-inspector-body{min-height:220px;overflow:auto;scrollbar-width:thin;flex:1 1 auto}#ozon-structure-root .se-inspector-context{flex:0 0 auto;padding-bottom:9px;margin-bottom:3px;border-bottom:1px solid var(--ozon-fcrm-border,#e1e7ef)}#ozon-structure-root .se-inspector-context h3{margin:0 0 5px}#ozon-structure-root .se-inspector-context small{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;color:var(--ozon-fcrm-muted,#697a8c);overflow-wrap:anywhere}'+
      '#ozon-structure-root .se-canvas-wrap{position:relative;background:var(--ozon-fcrm-hover,#dfe3e9);padding:12px;border-radius:8px;display:flex;justify-content:center;min-width:0}#ozon-structure-root canvas[data-se-canvas]{display:block;width:100%;max-width:100%;height:auto;aspect-ratio:16/9;background:#0c0e10;cursor:pointer}#ozon-structure-root .se-preview-link{position:absolute;display:block;border:2px solid transparent;border-radius:4px}#ozon-structure-root .se-preview-link:focus-visible{outline:3px solid #8bb4ff;outline-offset:1px}'+
      '#ozon-structure-root .se-drag-target{outline:2px solid #005bff!important;outline-offset:1px}#ozon-structure-root .se-layer.se-drop-before{box-shadow:inset 0 3px #005bff}#ozon-structure-root .se-layer.se-drop-after{box-shadow:inset 0 -3px #005bff}#ozon-structure-root .se-slide.se-drop-before{box-shadow:inset 3px 0 #005bff}#ozon-structure-root .se-slide.se-drop-after{box-shadow:inset -3px 0 #005bff}#ozon-structure-root .se-slide.se-drop-inside{background:#dce9ff;outline:3px solid #005bff}#ozon-structure-root .se-layer[draggable=true],#ozon-structure-root .se-slide[draggable=true],#ozon-structure-root [data-se-drag-entity]{cursor:grab}#ozon-structure-root [data-se-drag-entity]::before{content:"⠿";color:var(--ozon-fcrm-muted,#687b91);margin-right:6px}#ozon-structure-root [data-se-drag-entity].se-drop-before{box-shadow:inset 0 3px #005bff}#ozon-structure-root [data-se-drag-entity].se-drop-after{box-shadow:inset 0 -3px #005bff}'+
      '#ozon-structure-root .se-caption{display:flex;justify-content:space-between;gap:10px;color:var(--ozon-fcrm-muted,#627187);font-size:11px;margin-top:8px}#ozon-structure-root .se-tree-col{margin:12px 0}#ozon-structure-root .se-layer{display:block;width:100%;text-align:left;margin-top:5px;overflow-wrap:anywhere;white-space:normal}#ozon-structure-root .se-layer[draggable=true]{display:flex;align-items:flex-start;gap:6px}#ozon-structure-root .se-layer[draggable=true]::before{content:"⠿";flex:none;color:var(--ozon-fcrm-muted,#687b91);font-size:15px;line-height:1;letter-spacing:-2px;margin-top:1px}#ozon-structure-root .se-layer-group{font-weight:600}#ozon-structure-root .se-tree-children{margin-left:9px;padding-left:9px;border-left:2px solid var(--ozon-fcrm-border,#c8d3e2)}'+
      '#ozon-structure-root .se-panel label{display:block;font-weight:600;margin:12px 0;color:var(--ozon-fcrm-text,#46566a)}#ozon-structure-root .se-panel label :is(input:not([type=checkbox]):not([type=color]),textarea,select),#ozon-structure-root .se-add select{display:block;width:100%;border:1px solid var(--ozon-fcrm-border,#ccd7e4);background:var(--ozon-fcrm-input,#fff);color:var(--ozon-fcrm-text,#17283d);border-radius:8px;padding:8px;margin-top:5px;font-weight:400;min-width:0}'+
      '#ozon-structure-root .se-panel .se-toolbar-main label{display:inline-flex;align-items:center;gap:4px;margin:0;font-size:12px}#ozon-structure-root .se-panel .se-toolbar-main select{display:inline-block;width:auto;max-width:130px;margin:0;padding:5px 6px;min-height:32px;border:1px solid var(--ozon-fcrm-border,#ccd7e4);background:var(--ozon-fcrm-input,#fff);color:var(--ozon-fcrm-text,#17283d);border-radius:8px;font-weight:400}#ozon-structure-root .se-panel .se-toolbar-main [data-se-column-align]{max-width:95px}'+
      '#ozon-structure-root .se-panel .se-toolbar-main [data-se-column-ratio]{width:104px;max-width:104px}#ozon-structure-root .se-panel .se-toolbar-main [data-se-column-align]{width:102px;max-width:102px;font-size:11px}#ozon-structure-root .se-panel .se-zoom-controls strong{font-size:11px}#ozon-structure-root .se-panel .se-zoom-controls button{padding:5px 6px;font-size:12px;min-width:24px}#ozon-structure-root .se-panel .se-zoom-controls span{font-size:12px}'+
      '#ozon-structure-root .se-file{position:relative;display:flex;align-items:center;gap:8px;flex-wrap:wrap}#ozon-structure-root .se-file .se-file-input{position:absolute;width:1px;height:1px;opacity:0;clip-path:inset(50%);overflow:hidden}#ozon-structure-root .se-panel label.se-file-button{display:inline-flex;margin:0;padding:7px 10px;border:1px solid var(--ozon-fcrm-border,#d5deea);border-radius:8px;background:var(--ozon-fcrm-surface,#fff);color:var(--ozon-fcrm-link,#005bff);cursor:pointer;font-weight:600}#ozon-structure-root .se-file-input:focus-visible + .se-file-button{outline:2px solid var(--ozon-fcrm-focus,#005bff);outline-offset:2px}#ozon-structure-root .se-file span{color:var(--ozon-fcrm-muted,#697a8c);overflow-wrap:anywhere;font-size:12px}'+
      '#ozon-structure-root .se-panel label.se-check{display:flex;align-items:center;gap:8px;font-weight:500}#ozon-structure-root .se-panel input[type=checkbox]{width:16px;height:16px;accent-color:var(--ozon-fcrm-link,#005bff)}'+
      '#ozon-structure-root .se-field{display:grid;grid-template-columns:minmax(0,1fr) 104px;gap:8px;align-items:start}#ozon-structure-root .se-field>label{min-width:0}#ozon-structure-root .se-weight{font-size:11px}'+
      '#ozon-structure-root .se-cover-position-controls{display:grid;grid-template-columns:minmax(0,1fr) 82px;gap:10px;align-items:end}#ozon-structure-root .se-cover-position-controls label{font-size:11px;margin:0 0 8px}#ozon-structure-root .se-cover-position-controls input[type=range]{accent-color:var(--ozon-fcrm-link,#005bff);padding:0;border:0;background:transparent;height:34px}#ozon-structure-root .se-cover-position-controls input[aria-invalid=true]{border-color:var(--ozon-negative-text,#b0202b)}'+
      '#ozon-structure-root .se-color{display:grid;grid-template-columns:minmax(0,1fr) 82px;gap:8px;align-items:end}#ozon-structure-root .se-color input[type=color]{display:block;margin-top:5px;width:100%;height:34px;border:1px solid var(--ozon-fcrm-border,#ccd7e4);background:var(--ozon-fcrm-input,#fff);border-radius:8px;cursor:pointer}'+
      '#ozon-structure-root .se-actions{display:flex;gap:6px;flex-wrap:wrap;margin:12px 0}#ozon-structure-root .se-backup-actions{flex-wrap:nowrap}#ozon-structure-root .se-backup-actions button{flex:1 1 0;min-width:0;white-space:normal;font-size:11px}#ozon-structure-root .se-delete{color:var(--ozon-negative-text,#a52c31)!important}#ozon-structure-root .se-inspector-title{display:flex;justify-content:space-between;gap:8px}'+
      '#ozon-structure-root .se-element-actions,#ozon-structure-root .se-inspector-width{display:flex;flex-wrap:nowrap;align-items:center;gap:6px;overflow-x:auto;overflow-y:hidden;white-space:nowrap;scrollbar-width:thin;scroll-padding-inline:5px;padding:3px 2px 6px;margin:6px -2px 0}#ozon-structure-root .se-element-actions>*,#ozon-structure-root .se-inspector-width>*{flex:0 0 auto}#ozon-structure-root .se-inspector-width>span{font-size:11px;font-weight:600;margin-right:auto}#ozon-structure-root .se-inspector-width button{padding:5px 7px;min-height:30px;min-width:24px}#ozon-structure-root .se-toolbar-main::-webkit-scrollbar,#ozon-structure-root .se-element-actions::-webkit-scrollbar,#ozon-structure-root .se-inspector-width::-webkit-scrollbar{height:7px}#ozon-structure-root .se-toolbar-main::-webkit-scrollbar-thumb,#ozon-structure-root .se-element-actions::-webkit-scrollbar-thumb,#ozon-structure-root .se-inspector-width::-webkit-scrollbar-thumb{background:var(--ozon-fcrm-muted,#97a6b6);border-radius:8px}'+
      '#ozon-structure-root .se-add{display:grid;gap:6px;margin-top:10px;padding-top:10px;border-top:1px solid var(--ozon-fcrm-border,#e1e7ef);flex:0 0 auto}#ozon-structure-root .se-add select{margin:0}#ozon-structure-root .se-section{border-top:1px solid var(--ozon-fcrm-border,#e1e7ef);margin-top:14px;padding-top:12px}#ozon-structure-root .se-disclosure>summary{cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px;list-style:none}#ozon-structure-root .se-disclosure>summary::before{content:"▸";color:var(--ozon-fcrm-muted,#697a8c)}#ozon-structure-root .se-disclosure[open]>summary::before{content:"▾"}#ozon-structure-root .se-disclosure>summary strong{flex:1}#ozon-structure-root .se-disclosure>summary span{color:var(--ozon-fcrm-muted,#697a8c);font-size:11px;text-align:right;overflow-wrap:anywhere}'+
      '#ozon-structure-root .se-deck{display:flex;align-items:center;gap:8px;min-width:0;margin:0 0 8px}#ozon-structure-root .se-deck>strong{white-space:nowrap}#ozon-structure-root .se-deck-list{display:flex;flex:1;min-width:0;overflow-x:auto;gap:5px;scrollbar-width:thin;padding:2px}#ozon-structure-root .se-app button.se-slide{width:160px;min-width:160px;display:flex;align-items:center;gap:7px;text-align:left;padding:5px 8px}#ozon-structure-root .se-slide span{min-width:0}#ozon-structure-root .se-slide strong{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#ozon-structure-root .se-slide small{display:block;color:var(--ozon-fcrm-muted,#697a8c);font-size:10px}#ozon-structure-root .se-slide-number{font-weight:700;color:var(--ozon-fcrm-link,#005bff)}#ozon-structure-root .se-slide-manager{width:min(700px,100%);max-height:85vh;overflow:auto}#ozon-structure-root .se-preview .se-deck{display:none}'+
      '@keyframes se-accordion-in{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:translateY(0)}}#ozon-structure-root .se-disclosure[open]>:not(summary),#ozon-structure-root .se-table-row[open]>:not(summary){animation:se-accordion-in .18s ease-out}#ozon-structure-root .se-disclosure,#ozon-structure-root .se-table-row{interpolate-size:allow-keywords}#ozon-structure-root .se-disclosure::details-content,#ozon-structure-root .se-table-row::details-content{block-size:0;overflow:hidden;transition:block-size .2s ease,content-visibility .2s allow-discrete}#ozon-structure-root .se-disclosure[open]::details-content,#ozon-structure-root .se-table-row[open]::details-content{block-size:auto}@media(prefers-reduced-motion:reduce){#ozon-structure-root .se-disclosure::details-content,#ozon-structure-root .se-table-row::details-content{transition:none}#ozon-structure-root .se-disclosure[open]>:not(summary),#ozon-structure-root .se-table-row[open]>:not(summary){animation:none}}'+
      '#ozon-structure-root .se-table-row{margin:8px 0;padding:8px;border:1px solid var(--ozon-fcrm-border,#d5deea);background:var(--ozon-fcrm-raised,#f8fafc);border-radius:8px}#ozon-structure-root .se-table-row summary{cursor:pointer;overflow-wrap:anywhere;font-weight:600}'+
      '#ozon-structure-root .se-alert{background:var(--ozon-negative-bg,#fff3ec);color:var(--ozon-negative-text,#9e3b18);padding:10px;border-radius:8px;margin:10px 0}#ozon-structure-root [data-se-overflow],#ozon-structure-root [data-se-export-errors],#ozon-structure-root [data-se-content-warnings]{max-height:100px;overflow:auto;overflow-wrap:anywhere;scrollbar-width:thin}#ozon-structure-root .se-error{color:var(--ozon-negative-text,#b0202b)!important}#ozon-structure-root .se-problem{display:inline!important;color:var(--ozon-negative-text,#9e242b)!important;margin:3px;padding:4px!important;white-space:normal}'+
      '#ozon-structure-root .se-message{background:var(--ozon-fcrm-accent-surface,#e8f0ff);color:var(--ozon-fcrm-text,#14233a);padding:10px;border-radius:8px;margin:10px 0}#ozon-structure-root .se-message.is-error{background:var(--ozon-negative-bg,#fff3ec);color:var(--ozon-negative-text,#9e3b18)}'+
      '#ozon-structure-root .se-top-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}#ozon-structure-root .se-top-actions button{white-space:nowrap}#ozon-structure-root .se-empty{padding:10px 0}#ozon-structure-root .se-preview .se-side,#ozon-structure-root .se-preview .se-separator{display:none}#ozon-structure-root .se-preview .se-columns,#ozon-structure-root .se-app.se-preview.se-layers-hidden .se-columns{grid-template-columns:minmax(0,1fr)}'+
      '#ozon-structure-root .se-app .se-modal h3{color:var(--ozon-fcrm-text,#14233a);font-weight:700;line-height:1.3;margin:0 0 20px}#ozon-structure-root .se-modal :is(.se-add-top,.se-modal-fields){display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}#ozon-structure-root .se-modal label{display:block;color:var(--ozon-fcrm-text,#14233a);font-size:12px;font-weight:600;min-width:0}#ozon-structure-root .se-modal select{display:block;width:100%;max-width:none;min-height:36px;margin-top:6px;padding:7px 10px;border:1px solid var(--ozon-fcrm-border,#ccd7e4);border-radius:8px;background:var(--ozon-fcrm-input,#fff);color:var(--ozon-fcrm-text,#17283d)}#ozon-structure-root .se-modal-section{margin-top:20px;padding-top:16px;border-top:1px solid var(--ozon-fcrm-border,#ccd7e4)}#ozon-structure-root .se-modal-section>strong{display:block;font-size:12px;margin-bottom:10px;color:var(--ozon-fcrm-text,#14233a)}#ozon-structure-root .se-modal .se-actions{margin-top:22px;gap:8px}#ozon-structure-root .se-modal select:focus-visible{outline:2px solid var(--ozon-fcrm-focus,#005bff);outline-offset:2px}'+
      '#ozon-structure-root .se-modal-backdrop{position:fixed;inset:0;z-index:2147483645;background:#07102699;display:flex;align-items:center;justify-content:center;padding:20px}#ozon-structure-root .se-modal{background:var(--ozon-fcrm-surface,#fff);color:var(--ozon-fcrm-text,#14233a);border-radius:12px;padding:24px;width:min(460px,100%);box-shadow:0 12px 50px #0005}#ozon-structure-root .se-table-modal{width:min(1150px,96vw);max-height:92vh;overflow:auto}#ozon-structure-root .se-modal-backdrop.se-table-fullscreen{padding:0}#ozon-structure-root .se-table-fullscreen .se-table-modal{box-sizing:border-box;width:100vw;height:100dvh;max-width:none;max-height:none;border-radius:0}#ozon-structure-root .se-table-fullscreen .se-data-scroll{max-height:calc(100dvh - 340px)}#ozon-structure-root .se-table-modal-head{display:flex;justify-content:space-between;align-items:center;gap:12px}#ozon-structure-root .se-table-modal-layout{display:grid;grid-template-columns:minmax(0,1fr) 270px;gap:14px}#ozon-structure-root .se-table-modal-main{min-width:0}#ozon-structure-root .se-table-modal-grid{border-collapse:collapse;min-width:100%}#ozon-structure-root .se-table-modal-grid th,#ozon-structure-root .se-table-modal-grid td{min-width:210px;vertical-align:top;padding:5px;border:1px solid var(--ozon-fcrm-border,#ccd7e4)}#ozon-structure-root .se-table-modal-grid td.is-active{outline:2px solid #005bff;outline-offset:-2px}#ozon-structure-root .se-table-modal-grid input,#ozon-structure-root .se-table-modal-grid textarea,#ozon-structure-root .se-table-modal-cell input:not([type=checkbox]),#ozon-structure-root .se-table-modal-cell textarea,#ozon-structure-root .se-table-modal-cell select{width:100%;min-width:0}#ozon-structure-root .se-table-modal-grid .se-modal-column{display:grid;grid-template-columns:minmax(0,1fr) 44px 12px 26px 26px;gap:3px;align-items:center}#ozon-structure-root .se-modal-column select{min-width:65px}#ozon-structure-root .se-table-modal-grid .se-modal-column input[type=number]{width:100%;min-width:0}#ozon-structure-root .se-modal-column button{padding:4px}#ozon-structure-root .se-cell-highlight-preview{white-space:pre-wrap;overflow-wrap:anywhere;padding:6px;border-radius:4px;background:var(--ozon-fcrm-raised,#f2f5f9)}#ozon-structure-root .se-cell-highlight-preview mark{background:#AEFF65;color:#101214}#ozon-structure-root .se-table-modal-cell{padding:12px;border:1px solid var(--ozon-fcrm-border,#ccd7e4);border-radius:8px}#ozon-structure-root .se-table-modal-cell label{display:block;margin:8px 0}#ozon-structure-root .se-table-modal-cell textarea{display:block}#ozon-structure-root .se-modal h3{margin:0 0 10px;font-size:17px}#ozon-structure-root .se-modal p{margin:0 0 18px;color:var(--ozon-fcrm-text,#46566a)}#ozon-structure-root .se-modal .se-actions{justify-content:flex-end}'+
      '#ozon-structure-root .se-table-modal{display:flex;flex-direction:column;min-height:0;overflow:hidden;padding:20px 24px}#ozon-structure-root .se-table-modal-head{flex:0 0 auto;padding-bottom:12px;border-bottom:1px solid var(--ozon-fcrm-border,#d5deea)}#ozon-structure-root .se-app .se-table-modal-head h3{margin:0}#ozon-structure-root .se-table-modal-head .se-actions{margin:0;justify-content:flex-end}#ozon-structure-root .se-table-modal>p{margin:10px 0;color:var(--ozon-fcrm-muted,#627187)}#ozon-structure-root .se-table-modal-layout{flex:1 1 auto;min-height:0;grid-template-columns:minmax(0,1fr) clamp(320px,32vw,420px);gap:16px;align-items:stretch}#ozon-structure-root .se-table-modal-main{overflow:auto;min-height:0;overscroll-behavior:contain}#ozon-structure-root .se-table-modal-cell{min-width:0;min-height:0;overflow:auto;overscroll-behavior:contain;padding:16px;background:var(--ozon-fcrm-raised,#f8fafc)}#ozon-structure-root .se-table-modal-cell h4{margin:0 0 12px;font-size:15px}#ozon-structure-root .se-table-modal-cell .se-option-group{margin-top:16px;padding-top:14px}#ozon-structure-root .se-table-modal-cell .se-field{grid-template-columns:minmax(0,1fr) 100px;gap:8px}#ozon-structure-root .se-table-modal-grid .se-modal-column input[type=number]{appearance:textfield;-moz-appearance:textfield;padding:7px 3px;text-align:center;font-variant-numeric:tabular-nums}#ozon-structure-root .se-table-modal-grid .se-modal-column input[type=number]::-webkit-inner-spin-button,#ozon-structure-root .se-table-modal-grid .se-modal-column input[type=number]::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}#ozon-structure-root .se-table-modal :is(input:not([type=checkbox]):not([type=color]),textarea,select){box-sizing:border-box;width:100%;min-width:0;max-width:100%;font:400 14px/1.35 Arial,sans-serif;color:var(--ozon-fcrm-text,#17283d);background:var(--ozon-fcrm-input,#fff);border:1px solid var(--ozon-fcrm-border,#bcc9d8);border-radius:8px;padding:8px 10px;margin-top:4px}#ozon-structure-root .se-table-modal :is(input,textarea,select):focus-visible{outline:2px solid var(--ozon-fcrm-focus,#005bff);outline-offset:1px}#ozon-structure-root .se-table-modal-cell .se-check{display:flex;align-items:flex-start;gap:8px}#ozon-structure-root .se-table-modal-cell .se-check input{flex:none;margin:3px 0 0}#ozon-structure-root .se-table-modal-cell .se-actions{justify-content:flex-start;gap:6px;margin:10px 0}#ozon-structure-root .se-table-modal-cell .se-table-row>summary{padding:10px;font-weight:600;overflow-wrap:anywhere}#ozon-structure-root .se-table-modal .se-table-row[open]>:not(summary){animation:none}#ozon-structure-root .se-table-modal .se-table-row::details-content{transition:none}#ozon-structure-root .se-table-modal-message{padding:8px 10px;border-radius:6px;background:#e8f0ff}#ozon-structure-root .se-table-modal-message.is-error{background:#fff3ec;color:#9e3b18}'+
      '@media(max-width:1100px){#ozon-structure-root .se-app.se-layers-hidden .se-columns{grid-template-columns:minmax(0,1fr)}#ozon-structure-root .se-columns{grid-template-columns:190px minmax(0,1fr)}#ozon-structure-root .se-separator{display:none}#ozon-structure-root .se-inspector{grid-column:1/-1;max-height:none;overflow:visible}#ozon-structure-root .se-inspector-body{overflow:visible}#ozon-structure-root .se-preview .se-columns{grid-template-columns:1fr}}'+
      '@media(max-width:700px){#ozon-structure-root .se-table-modal-layout{display:flex;flex-direction:column;overflow:auto}#ozon-structure-root .se-table-modal-main,#ozon-structure-root .se-table-modal-cell{overflow:visible;flex:none}#ozon-structure-root .se-columns{grid-template-columns:1fr}#ozon-structure-root .se-side{max-height:none}#ozon-structure-root .se-layers{overflow:visible}#ozon-structure-root .se-left-scroll{overflow:visible}#ozon-structure-root .se-inspector{grid-column:auto}}'+
    '</style><section class="se-app '+(preview?'se-preview':'')+(layersHidden?' se-layers-hidden':'')+'" aria-label="Подготовка слайда">'+
      '<header class="se-head"><div class="se-head-meta"><h2>Подготовка презентации</h2><span class="se-hint">Слайды 16:9 · черновик хранится только в этом браузере</span><span data-se-save role="status" class="se-hint"></span><button type="button" data-se-retry data-se-action="retry" hidden>Повторить сохранение</button></div>'+
      '<div class="se-top-actions"><button type="button" data-se-action="preview">'+(preview?'Вернуться к редактированию':'Предпросмотр')+'</button><button type="button" data-se-action="export-backup" aria-label="Скачать копию всех презентаций в JSON">Скачать копию (JSON)</button><button type="button" data-se-action="pptx" aria-label="Скачать PPTX с редактируемым текстом и фигурами">Скачать PPTX</button><button type="button" class="se-primary" data-se-action="pdf">Скачать PDF</button></div></header>'+
      (addModalOpen && !pendingConfirm?'<div class="se-modal-backdrop"><div class="se-modal se-add-modal" role="dialog" aria-modal="true" aria-labelledby="se-add-title"><h3 id="se-add-title">Добавить элемент</h3>'+addControls+'<div class="se-actions"><button type="button" data-se-action="close-add-modal">Отмена</button><button type="button" class="se-primary" data-se-action="add">Добавить</button></div></div></div>':'')+
      (layoutModalOpen && !pendingConfirm?'<div class="se-modal-backdrop"><div class="se-modal se-layout-modal" role="dialog" aria-modal="true" aria-labelledby="se-layout-title"><h3 id="se-layout-title">Разметка слайда</h3><div class="se-modal-fields"><label>Количество колонок<select data-se-layout-select aria-label="Разметка слайда">'+layoutOptions+'</select></label>'+(ratioSelector?'<label>Пропорции'+ratioSelector+'</label>':'')+'</div><div class="se-modal-section"><strong>Размещение элементов</strong><div class="se-modal-fields" role="group" aria-label="Размещение элементов в колонках">'+columnSelectors+'</div></div><div class="se-actions"><button type="button" data-se-action="close-layout-modal">Готово</button></div></div></div>':'')+
      tableModalMarkup()+
      (pendingConfirm?'<div class="se-modal-backdrop"><div class="se-modal" role="dialog" aria-modal="true" aria-labelledby="se-dialog-title" aria-describedby="se-dialog-description"><h3 id="se-dialog-title">Подтвердите действие</h3><p id="se-dialog-description">'+escapeHtml(pendingConfirm.text)+'</p>'+(pendingConfirm.kind==='slide-transfer'?'<label>Место на слайде<select data-se-transfer-target aria-label="Место на слайде">'+slideTransferOptions(pendingConfirm.transfer).map(option=>'<option value="'+escapeHtml(option.value)+'">'+escapeHtml(option.label)+'</option>').join('')+'</select></label>':'')+'<div class="se-actions"><button type="button" data-se-action="cancel-confirm">Отмена</button><button type="button" class="se-primary" data-se-action="accept-confirm">Продолжить</button></div></div></div>':'')+
      (corrupt?'<div class="se-alert">'+escapeHtml(storageError || 'Сохранённая презентация повреждена. Исходная запись ещё не заменена.')+(corruptBackup!==null?' <button type="button" data-se-action="export-corrupt">'+(corruptSource==='legacy'?'Скачать повреждённый старый черновик':'Скачать повреждённую презентацию')+'</button>':'')+(recoverableRecordBackup!==null?' <button type="button" data-se-action="export-recoverable-record">Скачать презентации из записи</button>':'')+' <button type="button" data-se-action="export-backup">Скачать текущие правки</button>'+(unsupportedRecord || corruptRecoveryApproved?'':' <button type="button" data-se-action="new-after-corrupt">Начать новую презентацию</button>')+'</div>':'')+
      (!corrupt && detachedCorruptBackup?'<div class="se-alert" role="alert">'+(corruptBackup!==null?'Исходная повреждённая запись доступна для скачивания из этого окна. <button type="button" data-se-action="export-corrupt">'+(corruptSource==='legacy'?'Скачать повреждённый старый черновик':'Скачать повреждённую презентацию')+'</button>':'Полную исходную запись нельзя выгрузить; доступны извлечённые презентации. <button type="button" data-se-action="export-recoverable-record">Скачать презентации из записи</button>')+(corruptBackupDownloaded?' Копия передана браузеру.':'')+'</div>':'')+
      (corrupt && legacyNotice?(unsupportedRecord?'<div class="se-message" role="status">Доступна исходная запись старого черновика. <button type="button" data-se-action="legacy-export">Скачать старый черновик</button></div>':legacyNotice.state==='pending'?'<div class="se-message" role="status">Выбор для старого черновика сохраняется…</div>':(legacyNotice.document?'<div class="se-message" role="status">Доступен старый черновик. <button type="button" data-se-action="legacy-recover">Восстановить старый черновик</button> <button type="button" data-se-action="legacy-skip">Не переносить</button></div>':
        (corruptSource==='legacy'?'<div class="se-message" role="status">Исходный черновик можно скачать выше; продолжить можно без него. <button type="button" data-se-action="legacy-skip">Не переносить</button></div>':'<div class="se-alert" role="alert">Старый черновик тоже повреждён. <button type="button" data-se-action="legacy-export">Скачать повреждённый старый черновик</button> <button type="button" data-se-action="legacy-skip">Не переносить</button></div>'))):'')+
      (conflict?'<div class="se-alert">'+escapeHtml(storageError)+' <button type="button" data-se-action="export-backup">Скачать свою копию</button> <button type="button" data-se-action="reload-saved">Загрузить сохранённую версию</button></div>':'')+
      source237Recovery.map(item=>'<div class="se-alert" role="alert">Выбранные презентации 3.5.237 не сохранены. Скачайте их, чтобы позднее загрузить и редактировать. <button type="button" data-se-action="source237-export-pending" data-se-recovery-id="'+escapeHtml(item.id)+'">Скачать выбранные презентации 3.5.237</button>'+(item.downloaded?' Копия передана браузеру.':'')+'</div>').join('')+
      (source237Error?'<div class="se-alert" role="alert">'+escapeHtml(source237Error)+(source237RecoverableBackup?' <button type="button" data-se-action="source237-export-recoverable">Скачать презентации из записи 3.5.237</button>':'')+' <button type="button" data-se-action="source237-recheck">Повторить проверку</button>'+(source237Blocked?' <button type="button" data-se-action="export-backup">Скачать текущую копию</button>':'')+'</div>':'')+
      (source237Notice?'<div class="'+(source237Notice.valid?'se-message':'se-alert')+'" role="'+(source237Notice.valid?'status':'alert')+'">'+
        (source237Notice.state==='pending'?'Решение по презентациям 3.5.237 сохраняется…':source237Notice.valid?'Обнаружены изменения презентаций 3.5.237. Можно открыть их как отдельные редактируемые копии.':'Презентации 3.5.237 повреждены; исходную запись можно скачать.')+
        (source237Notice.state==='pending'?'':(source237Notice.valid && !unsupportedRecord?' <button type="button" data-se-action="source237-copy">Создать отдельные копии</button>':'')+' <button type="button" data-se-action="source237-export">Скачать исходную запись 3.5.237</button>'+(unsupportedRecord?'':' <button type="button" data-se-action="source237-skip">Не переносить</button>'))+'</div>':'')+
      source236Recovery.map(item=>'<div class="se-alert" role="alert">Выбранная копия '+escapeHtml(item.origin || '3.5.236')+' не сохранена. Скачайте её, чтобы позднее загрузить и редактировать. <button type="button" data-se-action="source236-export-pending" data-se-recovery-id="'+escapeHtml(item.id)+'">Скачать выбранную копию '+escapeHtml(item.origin || '3.5.236')+'</button>'+(item.downloaded?' Копия передана браузеру.':'')+'</div>').join('')+
      (source236Error?'<div class="se-alert" role="alert">'+escapeHtml(source236Error)+(source236RecoverableBackup?' <button type="button" data-se-action="source236-export-recoverable">Скачать презентацию из записи 3.5.236</button>':'')+' <button type="button" data-se-action="source236-recheck">Повторить проверку</button>'+(source236Blocked?' <button type="button" data-se-action="export-backup">Скачать текущую копию</button>':'')+'</div>':'')+
      (source236Notice?'<div class="'+(source236Notice.valid?'se-message':'se-alert')+'" role="'+(source236Notice.valid?'status':'alert')+'">'+
        (source236Notice.state==='pending'?'Решение по презентации 3.5.236 сохраняется…':source236Notice.valid?'Обнаружены изменения презентации 3.5.236. Можно открыть их как отдельную редактируемую копию.':'Презентация 3.5.236 повреждена; её исходную запись можно скачать.')+
        (source236Notice.state==='pending'?'':(source236Notice.valid && !unsupportedRecord?' <button type="button" data-se-action="source236-copy">Создать отдельную копию</button>':'')+' <button type="button" data-se-action="source236-export">Скачать исходную запись 3.5.236</button>'+(unsupportedRecord?'':' <button type="button" data-se-action="source236-skip">Не переносить</button>'))+'</div>':'')+
      (legacyCheckError?'<div class="se-alert" role="alert">'+escapeHtml(legacyCheckError)+' <button type="button" data-se-action="legacy-recheck">Повторить проверку</button></div>':'')+
      (!corrupt && legacyNotice?'<div class="'+(legacyNotice.document?'se-message':'se-alert')+'" role="'+(legacyNotice.document?'status':'alert')+'">'+
        (legacyNotice.state==='pending'?'Выбор для старого черновика сохраняется…':legacyNotice.document?'Обнаружен изменённый черновик старой версии. Текущая презентация и старый черновик сохранены отдельно.':'Старый черновик изменён, но его не удалось прочитать. Текущая презентация не изменена.')+
        (legacyNotice.state==='pending'?'':(legacyNotice.document?(source236Blocked?' <button type="button" data-se-action="legacy-recover">Восстановить старый черновик</button>':' <button type="button" data-se-action="legacy-add">Добавить старый черновик слайдом</button>'):' <button type="button" data-se-action="legacy-export">Скачать исходную запись</button>')+
        ' <button type="button" data-se-action="legacy-skip">Не переносить</button>')+'</div>':'')+
      '<div class="se-message '+(messageKind==='error'?'is-error':'')+'" data-se-message role="'+(messageKind==='error'?'alert':'status')+'" '+(message?'':'hidden')+'>'+escapeHtml(message)+'</div><div class="se-message" data-se-content-warnings role="status" tabindex="0" hidden></div><div class="se-alert" data-se-overflow role="alert" hidden></div>'+
      (exportErrors.length?'<div class="se-alert" data-se-export-errors role="alert"><strong>Проверьте слайды перед экспортом:</strong> '+exportErrors.map(error=>'<button type="button" data-se-error-slide="'+escapeHtml(error.slideId)+'" data-se-error-item="'+escapeHtml(error.id)+'" data-se-problem-entity="'+escapeHtml(error.entityId)+'" data-se-problem-kind="'+escapeHtml(error.kind)+'">Слайд '+error.index+': '+escapeHtml(error.title)+' — '+escapeHtml(error.label)+'</button>').join(' ')+'</div>':'')+
      sharedMarkup()+slideList()+'<div class="se-columns"><aside class="se-panel se-side se-layers"><div class="se-left-scroll"><h3>Слои слайда</h3><p class="se-hint">Перетаскивайте слои за точки. Чтобы перенести на другой слайд, отпустите слой или его содержимое на миниатюре слайда.</p><button type="button" class="se-layer '+(selected==='section'?'is-active':'')+'" data-se-select="section" aria-pressed="'+(selected==='section')+'">Левый заголовок</button>'+
      '<button type="button" class="se-layer '+(selected==='title'?'is-active':'')+'" data-se-select="title" aria-pressed="'+(selected==='title')+'">Основной заголовок</button>'+
      (doc.template==='cover'?['coverSubtitle','coverSpeakers','coverDate'].map(key=>'<button type="button" class="se-layer '+(selected===key?'is-active':'')+'" data-se-select="'+key+'" aria-pressed="'+(selected===key)+'">'+({coverSubtitle:'Подзаголовок',coverSpeakers:'Спикеры',coverDate:'Дата'})[key]+'</button>').join(''):tree())+'</div>'+
      '</aside>'+
      '<main class="se-panel"><div class="se-toolbar-main" role="region" tabindex="0" aria-label="Настройки слайда и масштаб; при необходимости прокрутите по горизонтали">'+(preview?'':'<button type="button" data-se-action="toggle-layers" aria-pressed="'+(!layersHidden)+'">'+(layersHidden?'Показать слои':'Скрыть слои')+'</button>')+(preview?'<div class="se-toolbar-group"><button type="button" data-se-action="preview-previous" aria-label="Предыдущий слайд" '+(activeSlideIndex<=0?'disabled':'')+'>←</button><span aria-live="polite">Слайд '+(activeSlideIndex+1)+' из '+deck.slides.length+'</span><button type="button" data-se-action="preview-next" aria-label="Следующий слайд" '+(activeSlideIndex<0 || activeSlideIndex>=deck.slides.length-1?'disabled':'')+'>→</button><button type="button" data-se-action="refresh-jira-statuses">Обновить статусы Jira</button></div>':(doc.template==='cover'?'<strong>Титульный слайд</strong>':'<button type="button" data-se-action="open-layout-modal">Разметка</button>'))+(preview || doc.template==='cover'?'':'<button type="button" data-se-action="open-add-modal">+ Добавить элемент</button>')+(preview || !foundContext?'':'<button type="button" data-se-action="duplicate-item" aria-label="Дублировать выбранный элемент">Дублировать элемент</button>')+zoomControls+'</div>'+
      '<div class="se-canvas-wrap"><canvas data-se-canvas draggable="true" tabindex="0" aria-label="Предпросмотр слайда. Элементы также доступны в списке слоёв"></canvas></div>'+
      '<div class="se-caption"><span>Нажмите на элемент или выберите его слева</span><span>16:9</span></div><p data-se-font-notice class="se-hint" hidden></p><p class="se-hint">PDF содержит изображение слайда; текст в нём нельзя выделить.</p></main>'+
      '<div class="se-separator" data-se-inspector-separator role="separator" tabindex="0" aria-label="Ширина панели свойств" aria-orientation="vertical"></div><aside class="se-panel se-side se-inspector" aria-label="Свойства выбранного элемента"><div class="se-inspector-body">'+inspector()+'</div></aside></div></section>';
    container.scrollTop=rootScrollTop;container.scrollLeft=rootScrollLeft;const deckStrip=container.querySelector('.se-deck-list');if(deckStrip)deckStrip.scrollLeft=deckScroll;
    const toolbar=container.querySelector('.se-toolbar-main'),actions=container.querySelector('.se-element-actions'),widthActions=container.querySelector('.se-inspector-width');
    if(toolbar)toolbar.scrollLeft=toolbarScroll;if(actions)actions.scrollLeft=actionScroll;if(widthActions)widthActions.scrollLeft=widthScroll;
    if(shared && (!sharedClient?.selected || sharedError)){container.querySelectorAll('.se-columns input,.se-columns textarea,.se-columns select,.se-columns button').forEach(el=>{el.disabled=true;});}
    observeLayout();applyInspectorWidth();updateStatus();redraw();
    const body=container.querySelector('.se-inspector-body');if(body)body.scrollTop=previousScroll;
    const left=container.querySelector('.se-left-scroll');if(left)left.scrollTop=leftScroll;
    if(selectionChanged && selected && left) {
      const selectedId=selected;revealLayer(selectedId);requestAnimationFrame(()=>revealLayer(selectedId));
    }
    if(pendingConfirm)container.querySelector('[data-se-action="cancel-confirm"]')?.focus();
    else if(wasFocused) {
      let restored=(confirmReturnFocus && container.querySelector(confirmReturnFocus)) ||
        (previousFocus && (modalHadFocus?container.querySelector('.se-table-modal')?.querySelector(previousFocus):container.querySelector(previousFocus))) ||
        (selected && container.querySelector('.se-left-scroll .se-layer[data-se-select="'+CSS.escape(selected)+'"]')) ||
        container.querySelector('[data-se-slide="'+CSS.escape(deck.activeId)+'"]');
      if(restored?.disabled || restored?.hidden)restored=container.querySelector('[data-se-action="zoom-fit"]') || container.querySelector('[data-se-slide="'+CSS.escape(deck.activeId)+'"]');
      confirmReturnFocus='';restored?.focus({preventScroll:true});
    }
    if(tableModal?.view){const modal=container.querySelector('.se-table-modal'),view=tableModal.view;if(modal){const layout=modal.querySelector('.se-table-modal-layout'),main=modal.querySelector('.se-table-modal-main'),cell=modal.querySelector('.se-table-modal-cell'),grid=modal.querySelector('.se-data-scroll'),paste=modal.querySelector('.se-paste');if(paste){paste.open=view.pasteOpen;const checkbox=paste.querySelector('[data-se-table-paste-header]');if(checkbox)checkbox.checked=view.pasteHeader;}modal.scrollTop=view.modalTop;if(layout){layout.scrollTop=view.layoutTop || 0;layout.scrollLeft=view.layoutLeft || 0;}if(main)main.scrollTop=view.mainTop;if(cell)cell.scrollTop=view.cellTop;if(grid){grid.scrollTop=view.gridTop;grid.scrollLeft=view.gridLeft;}}}
  }

  function syncCoverPositionControls(preserveNumber=false) {
    if(!container || doc.template!=='cover')return;
    const value=effectiveCoverPosition(doc),invalid=coverPositionDrafts.has(coverPositionDraftKey(deck.activeId));
    const number=container.querySelector('[data-se-cover-position-number]'),range=container.querySelector('[data-se-cover-position-range]'),error=container.querySelector('#se-cover-position-error');
    if(number){if(!preserveNumber)number.value=invalid?coverPositionDrafts.get(coverPositionDraftKey(deck.activeId)):String(value);number.setAttribute('aria-invalid',String(invalid));}
    if(range){range.value=String(value);range.setAttribute('aria-valuetext',value+'% доступного диапазона');}
    if(error)error.hidden=!invalid;
    container.querySelectorAll('[data-se-cover-position-preset]').forEach(button=>{const active=Number(button.dataset.seCoverPositionPreset)===value;button.classList.toggle('is-active',active);button.setAttribute('aria-pressed',String(active));});
  }
  function setCoverPosition(value,preserveNumber=false) {
    if(doc.template!=='cover' || !Number.isInteger(value) || value<0 || value>100)return;
    coverPositionDrafts.delete(coverPositionDraftKey(deck.activeId));
    if(!coverPositionSidecar(doc) || effectiveCoverPosition(doc)!==value){setDocumentCoverPosition(doc,value);save();}
    syncCoverPositionControls(preserveNumber);redraw();
  }
  function applyCoverPositionNumber(target) {
    if(doc.template!=='cover')return;
    const raw=target.value;
    if(!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw)<0 || Number(raw)>100){
      coverPositionDrafts.set(coverPositionDraftKey(deck.activeId),raw);
      syncCoverPositionControls(true);redraw();return;
    }
    setCoverPosition(Number(raw),true);
  }
  function applyInput(target) {
    const item=find(selected)?.item;
    if(target.dataset.seVizKind && item && (target.dataset.seVizField || target.dataset.seVizCell || target.dataset.seVizColor!==undefined || target.dataset.seVizMetricColor!==undefined || target.dataset.seVizSeriesWidth!==undefined || target.dataset.seVizSeriesMarker!==undefined)){
      const kind=target.dataset.seVizKind,v=item[kind];if(!['chart','metrics','kpi'].includes(kind) || !v)return false;
      if(target.dataset.seVizCell){const [row,col]=target.dataset.seVizCell.split(':').map(Number),table=analyticsRows(v.data);if(!Number.isInteger(row)||!Number.isInteger(col)||!table[row]||col<0||col>8)return false;while(table[row].length<=col)table[row].push('');table[row][col]=target.value.replace(/[\t\r\n]/g,' ');v.data=table.map(line=>line.join('\t')).join('\n');}
      else if(target.dataset.seVizSeriesWidth!==undefined){const i=Number(target.dataset.seVizSeriesWidth),n=Number(target.value);if(kind!=='chart'||!Number.isInteger(i)||i<0||i>7||![1,2,3,4].includes(n))return false;v.widths ||= [];while(v.widths.length<=i)v.widths.push(2);v.widths[i]=n;}
      else if(target.dataset.seVizSeriesMarker!==undefined){const i=Number(target.dataset.seVizSeriesMarker);if(kind!=='chart'||!Number.isInteger(i)||i<0||i>7)return false;v.seriesMarkers ||= [];while(v.seriesMarkers.length<=i)v.seriesMarkers.push(true);v.seriesMarkers[i]=target.checked;}
      else if(target.dataset.seVizMetricColor!==undefined){const i=Number(target.dataset.seVizMetricColor);if(kind!=='metrics'||!Number.isInteger(i)||i<0||i>23||!(target.value==='' || /^#[0-9a-f]{6}$/i.test(target.value)))return false;v.colors ||= [];while(v.colors.length<=i)v.colors.push('');v.colors[i]=target.value;}
      else if(target.dataset.seVizColor!==undefined){const i=Number(target.dataset.seVizColor),palette=['#AEFF65','#6A9CFC','#A989EF','#FA0F55','#FFCA56','#48D7B3'];if(kind!=='chart'||!Number.isInteger(i)||i<0||i>7||!/^#[0-9a-f]{6}$/i.test(target.value))return false;while(v.colors.length<=i)v.colors.push(palette[v.colors.length%palette.length]);v.colors[i]=target.value;}
      else {const key=target.dataset.seVizField;if(kind==='kpi' && key==='notePosition' && !Object.hasOwn(v,key))v.notePosition='auto';if(kind==='chart' && key==='note' && !Object.hasOwn(v,key))v.note='';if(kind==='chart' && key==='notePosition' && !Object.hasOwn(v,key))v.notePosition='bottom';if(kind==='chart' && key==='notePosition' && !['top','bottom'].includes(target.value))return false;if(!Object.hasOwn(v,key))return false;v[key]=target.type==='checkbox'?target.checked:['height','columns'].includes(key)?Number(target.value):(kind==='kpi' || (kind==='chart' && key==='note'))?target.value.slice(0,1000):target.value;}
      sectionState.set(sectionKey(item,kind),true);
    } else if(target.dataset.seSpeaker) {const person=(doc.coverExtraSpeakers || []).find(p=>p.id===target.dataset.seSpeakerId);if(!person || !['name','description'].includes(target.dataset.seSpeaker))return false;person[target.dataset.seSpeaker]=target.value;
    } else if(target.dataset.seDoc) {
      const key=target.dataset.seDoc;
      if((key==='section' || key==='subsystem') && doc.subsystem===undefined){const parts=sectionParts(doc);doc.section=parts.section;doc.subsystem=parts.subsystem;}
      if(key==='sectionWeight' && doc.subsystemWeight===undefined)doc.subsystemWeight=doc.sectionWeight===undefined?400:weight(doc.sectionWeight);
      doc[key]=key.endsWith('Weight')?Number(target.value):target.value;
      const label=container?.querySelector('[data-se-slide="'+deck.activeId+'"] strong');if(label && key==='title')label.textContent=doc.title || 'Без названия';
    } else if(target.dataset.seField && item) {
      const key=target.dataset.seField;item[key]=key.endsWith('Weight')||key==='innerColumns'||key==='imageShade'?Number(target.value):target.value;if(key==='innerColumns' && !groupRatios(item.innerColumns).some(option=>option[0]===item.innerRatio))item.innerRatio='equal';
      if(key==='color')item.colorMode='explicit';if(key==='backgroundColor')item.backgroundColorMode='explicit';if(key==='backgroundColorMode' && target.value==='explicit' && !item.backgroundColor)item.backgroundColor='#0C0E10';if(key==='themeMode' && target.value==='custom' && !item.themePalette)item.themePalette='blue';
      if(key==='linksLayout')sectionState.set(sectionKey(item,'links'),true);
      if(key==='title') {
        syncLayerNames();
      }
    } else if(target.dataset.seBadge && item) {
      sectionState.set(sectionKey(item,'badge'),true);
      const current=item.badges?.find(value=>value.id===target.dataset.seBadgeId);if(!current)return;activeBadgeId=current.id;
      const key=target.dataset.seBadge;current[key]=target.type==='checkbox'?target.checked:key.endsWith('Weight')?Number(target.value):target.value;
      if(key==='color')current.colorMode='explicit';
      const summary=container?.querySelector('[data-se-badge-item="'+CSS.escape(current.id)+'"] > summary');
      if(summary)summary.textContent=current.enabled?(current.text || 'Без названия')+' · '+(current.position==='bottom'?'снизу':'сверху'):'Выключен';
    } else if(target.dataset.seEntityField && item){
      const kind=target.dataset.seEntityKind,cellTable=target.dataset.seCellLinkTable?item.tables?.find(value=>value.id===target.dataset.seCellLinkTable):null,cellRow=cellTable?.rows.find(value=>value.id===target.dataset.seCellLinkRow),cellLinks=cellRow?.cellSettings?.[Number(target.dataset.seCellLinkSource)]?.links,entity=(cellTable?cellLinks:entityList(item,kind))?.find(value=>value.id===target.dataset.seEntityId);if(!entity)return;
      const key=target.dataset.seEntityField;
      const priorView=kind==='links'?linkViewSetting(entity)?.value:null;
      if(priorView?.value==='text' && priorView.variantAnchor!==(entity.variant || 'prominent'))priorView.value='standard';
      if(kind==='links' && key==='type'){
        if(!['jira','planner','figma'].includes(target.value))return false;entity.type=target.value;
      }else if(kind==='links' && key==='placement'){
        if(!['content','top','bottom'].includes(target.value))return false;entity.placement=target.value;
      }else if(kind==='links' && key==='variant'){
        if(target.value==='text')writeMarkedSetting(entity,LINK_VIEW_KEY,LINK_VIEW_KIND,validLinkView,{value:'text',variantAnchor:entity.variant || 'prominent'});
        else if(['prominent','compact'].includes(target.value)){entity.variant=target.value;if(priorView)priorView.value='standard';}
        else return false;
      }else if(kind==='links' && key==='linkComposition'){
        if(!['auto','merged','separate'].includes(target.value))return false;
        const existing=markedSetting(entity,LINK_COMPOSITION_KEY,LINK_COMPOSITION_KIND,validLinkComposition);
        if(target.value==='auto'){if(existing)delete entity[existing.key];}
        else writeMarkedSetting(entity,LINK_COMPOSITION_KEY,LINK_COMPOSITION_KIND,validLinkComposition,{value:target.value});
      }else if(kind==='tasks' && key==='statusShape'){
        if(!['dot','badge'].includes(target.value))return false;
        writeMarkedSetting(entity,TASK_STATUS_KEY,TASK_STATUS_KIND,validTaskStatus,{value:target.value});
      }else entity[key]=target.type==='checkbox'?target.checked:key.endsWith('Weight')?Number(target.value):target.value;
      activeEntityId=entity.id;selectedEntityId=entity.id;selectedEntityKind=kind;
      if(key==='color')entity.colorMode='explicit';
      if(key==='statusColor')entity.statusColorMode='explicit';
      if(key==='statusColorMode' && target.value==='explicit' && !entity.statusColor)entity.statusColor='#2559F6';
      if(key==='colorMode' && target.value==='explicit' && !entity.color)entity.color='#2559F6';
      const section=kind==='activities'?'gantt':kind==='events'?'calendar':kind;sectionState.set(sectionKey(item,section),true);
      const summary=cellTable?container?.querySelector('[data-se-cell-link-detail="'+CSS.escape(entity.id)+'"] > summary'):container?.querySelector('[data-se-entity="'+CSS.escape(entity.id)+'"] > summary');if(summary)summary.textContent=entity.label || 'Без названия';
    } else if(target.dataset.sePlanField && item){
      const plan=item[target.dataset.sePlan],key=target.dataset.sePlanField;if(!plan)return;
      if(target.dataset.sePlan==='calendar' && (key==='calendarView' || key==='calendarLegendColumns')){const old=calendarViewSetting(plan),view=key==='calendarView'?target.value:old.view,legendColumns=key==='calendarLegendColumns'?Number(target.value):old.legendColumns;if(!['compact','bands'].includes(view) || ![1,2,3].includes(legendColumns))return false;writeMarkedSetting(plan,CALENDAR_VIEW_KEY,CALENDAR_VIEW_KIND,validCalendarView,{view,legendColumns});}else plan[key]=key.endsWith('Weight')?Number(target.value):target.value;sectionState.set(sectionKey(item,target.dataset.sePlan),true);
    } else if(target.dataset.seTableColumn && item?.tables){
      const table=item.tables.find(value=>value.id===target.dataset.seTableId),index=Number(target.dataset.seColumnIndex),column=table?.gridColumns?.[index],key=target.dataset.seTableColumn;if(!column || !['title','type','color','width'].includes(key))return false;if(key==='type' && !['text','badge','link'].includes(target.value))return false;if(key==='color' && !/^#[0-9a-f]{6}$/i.test(target.value))return false;if(key==='width'){const n=Number(target.value);const statuses=container?.querySelectorAll('[data-se-table-width-sum="'+CSS.escape(table.id)+'"]') || [];if(!Number.isInteger(n) || n<1 || n>100){statuses.forEach(status=>status.textContent='Укажите ширину каждого столбца от 1 до 100%.');return false;}column.width=n;statuses.forEach(status=>status.textContent=tableWidthMessage(table.gridColumns));}else column[key]=target.value;sectionState.set(sectionKey(item,'table'),true);
    } else if(target.dataset.seTableSetting && item?.tables){
      const table=item.tables.find(value=>value.id===target.dataset.seTableId),row=table?.rows.find(value=>value.id===target.dataset.seRowId),index=Number(target.dataset.seColumnIndex),key=target.dataset.seTableSetting;if(!row || row.kind!=='item' || !Number.isInteger(index) || index<0 || !table.gridColumns.some((col,i)=>tableColumnSource(col,i)===index) || !['color','url','jiraSync','accent','note','statusStyle','linksLayout','linksGroup'].includes(key))return false;if(key==='color' && !/^#[0-9a-f]{6}$/i.test(target.value))return false;if(key==='statusStyle' && !['text','jira','neutral'].includes(target.value))return false;if(key==='linksLayout' && !['vertical','horizontal'].includes(target.value))return false;if(key==='linksGroup' && !['separate','grouped'].includes(target.value))return false;row.cellSettings ||= [];while(row.cellSettings.length<=index)row.cellSettings.push(null);row.cellSettings[index] ||= {};row.cellSettings[index][key]=key==='jiraSync'?target.checked:target.value;
    } else if(target.dataset.seTableCell!==undefined && item?.tables){
      const table=item.tables.find(value=>value.id===target.dataset.seTableId),row=table?.rows.find(value=>value.id===target.dataset.seRowId),index=Number(target.dataset.seTableCell);if(!row || row.kind!=='item' || !Number.isInteger(index) || index<0 || !table.gridColumns.some((col,i)=>tableColumnSource(col,i)===index+2))return false;row.extraCells ||= [];while(row.extraCells.length<=index)row.extraCells.push('');adjustCellHighlights(row,index+2,row.extraCells[index] || '',target.value);row.extraCells[index]=target.value;
    } else if(target.dataset.seTableRowField && item?.tables) {
      sectionState.set(sectionKey(item,'table'),true);
      const table=item.tables.find(value=>value.id===target.dataset.seTableId),row=table?.rows.find(value=>value.id===target.dataset.seRowId);if(!row)return;
      const key=target.dataset.seTableRowField;if(row.kind==='item' && (key==='number' || key==='text'))adjustCellHighlights(row,key==='number'?0:1,row[key] || '',target.value);row[key]=key.endsWith('Weight')||key==='weight'?Number(target.value):target.value;activeTableRow=row.id;
      if(key==='highlightColor')row.highlightColorMode='explicit';
      if(key==='highlightColor' || key==='highlightColorMode'){const warning=container?.querySelector('[data-se-table-color-warning="'+CSS.escape(row.id)+'"]');if(warning)warning.hidden=!tableColorWarning(item,row);}
      const summary=container?.querySelector('[data-se-table-row="'+CSS.escape(row.id)+'"] > summary');
      if(summary)summary.textContent=row.kind==='section'?'Раздел: '+(row.text || 'без названия'):'Пункт: '+[row.number,row.text].filter(Boolean).join(' ');
    } else if(target.matches('[data-se-table-layout]') && item?.tables) {
      sectionState.set(sectionKey(item,'table'),true);
      const table=item.tables.find(value=>value.id===target.dataset.seTableId);if(!table)return;table.layout=target.value;
    } else return false;
    save();redraw();return true;
  }
  // Update the inspector in place so changing one field does not replace the
  // whole panel, lose focus or flash the surrounding editor.
  function refreshInspector() {
    const body=container?.querySelector('.se-inspector-body');if(!body)return;
    const focus=focusSelector(document.activeElement),scroll=body.scrollTop,template=document.createElement('div');template.innerHTML=inspector();
    function patch(oldNode,newNode){
      if(oldNode.nodeType!==newNode.nodeType || oldNode.nodeName!==newNode.nodeName){oldNode.replaceWith(newNode.cloneNode(true));return;}
      if(oldNode.nodeType===3){if(oldNode.nodeValue!==newNode.nodeValue)oldNode.nodeValue=newNode.nodeValue;return;}
      if(oldNode.nodeType!==1)return;
      for(const attr of [...oldNode.attributes])if(!newNode.hasAttribute(attr.name))oldNode.removeAttribute(attr.name);
      for(const attr of [...newNode.attributes])if(oldNode.getAttribute(attr.name)!==attr.value)oldNode.setAttribute(attr.name,attr.value);
      let i=0;while(i<newNode.childNodes.length){const fresh=newNode.childNodes[i],current=oldNode.childNodes[i];if(!current)oldNode.appendChild(fresh.cloneNode(true));else patch(current,fresh);i++;}while(oldNode.childNodes.length>newNode.childNodes.length)oldNode.lastChild.remove();
      if(oldNode.tagName==='INPUT'){if(oldNode.type==='checkbox')oldNode.checked=newNode.checked;else if(oldNode.type!=='file' && oldNode.value!==newNode.value)oldNode.value=newNode.value;}
      else if(oldNode.tagName==='SELECT' && oldNode.value!==newNode.value)oldNode.value=newNode.value;
      else if(oldNode.tagName==='TEXTAREA' && oldNode.value!==newNode.value)oldNode.value=newNode.value;
    }
    let i=0;while(i<template.childNodes.length){const fresh=template.childNodes[i],current=body.childNodes[i];if(current)patch(current,fresh);else body.appendChild(fresh.cloneNode(true));i++;}while(body.childNodes.length>template.childNodes.length)body.lastChild.remove();
    body.scrollTop=scroll;if(focus && !body.contains(document.activeElement))body.querySelector(focus)?.focus({preventScroll:true});
  }
  function onInput(event) {
    if(shared && (!sharedClient?.selected || sharedError)){event.preventDefault();return;}
    const target=event.target;
    if(target.matches('[data-se-cover-position-number]')){applyCoverPositionNumber(target);return;}
    if(target.matches('[data-se-cover-position-range]')){setCoverPosition(Number(target.value));return;}
    if(target.dataset.seTablePaste){const item=find(selected)?.item;if(item)analyticsPasteDrafts.set(item.id+'|table|'+target.dataset.seTablePaste,target.value);return;}
    if(target.dataset.seVizPaste){const item=find(selected)?.item;if(item)analyticsPasteDrafts.set(item.id+'|'+target.dataset.seVizPaste,target.value);return;}
    if(target.tagName==='SELECT' || target.type==='checkbox' || target.type==='file')return;
    if(applyInput(target) && target.dataset.seModalRow && (target.dataset.seModalCell!==undefined || target.dataset.seModalPanel!==undefined)){const source=target.dataset.seModalCell ?? target.dataset.seModalPanel;for(const other of container.querySelectorAll('[data-se-modal-row]'))if(other!==target && other.dataset.seModalRow===target.dataset.seModalRow && (other.dataset.seModalCell ?? other.dataset.seModalPanel)===source)other.value=target.value;const table=find(selected)?.item?.tables?.find(value=>value.id===tableModal?.tableId),row=table?.rows.find(value=>value.id===target.dataset.seModalRow),preview=highlightPreview(target.value,row?.cellSettings?.[Number(source)]?.inlineHighlights),grid=[...container.querySelectorAll('[data-se-modal-cell]')].find(node=>node.dataset.seModalRow===target.dataset.seModalRow && node.dataset.seModalCell===source);for(const node of [grid?.parentElement?.querySelector('[aria-label="Акценты ячейки"]'),container.querySelector('.se-table-modal-cell [aria-label="Предпросмотр акцентов"]')])if(node)node.innerHTML=preview;}
  }
  function onChange(event) {
    if(shared && (!sharedClient?.selected || sharedError)){event.preventDefault();render();return;}
    const target=event.target;
    if(target.matches('[data-se-layout-select]')){changeLayout(target.value);if(target.isConnected)target.value=doc.layout==='2-asym'?'2':doc.layout;return;}
    if(target.matches('[data-se-image]')){readImage(target);return;}
    if(target.matches('[data-se-cover-avatar]')){readCoverAvatar(target);return;}
    if(target.matches('[data-se-speaker-avatar]')){readSpeakerAvatar(target);return;}
    if(target.matches('[data-se-import]')){readBackup(target);return;}
    if(target.matches('[data-se-add-type]')){addType=target.value;return;}
    if(target.matches('[data-se-add-column]')){addColumn=Number(target.value);return;}
    if(target.matches('[data-se-presentation]')){
      if(shared){setMessage('Выйдите из общей презентации, чтобы выбрать локальную.','error');render();return;}
      const next=presentations.find(item=>item.id===target.value);if(!next || next.id===activePresentationId)return;
      syncPresentation();activePresentationId=next.id;deck=next.deck;doc=deck.slides.find(slide=>slide.id===deck.activeId).document;selected=null;activeTableRow=null;save();render();return;
    }
    if(target.matches('[data-se-move-destination]') && target.value){const found=find(selected);if(moveItem(found,target.value)){save();render();setMessage('Элемент перемещён.');}return;}
    if(target.matches('[data-se-move-column]') && target.value!=='') {
      const found=find(selected),to=Number(target.value);
      if(found && !found.parent && doc.columns[to]){found.list.splice(found.index,1);doc.columns[to].push(found.item);save();render();return;}
    }
    if(target.matches('[data-se-column-ratio]')){
      if(['half','third','quarter'].includes(target.value) && ['2','2-asym'].includes(doc.layout) && doc.columns.length===2){
        // Only the widths change: never flatten or redistribute either column.
        doc.layout='2';setColumnRatio(doc,target.value);save();render();
      }
      return;
    }
    if(target.matches('[data-se-column-align]')){const index=Number(target.dataset.seColumnAlign);if(Number.isInteger(index) && doc.columns[index] && ['flow','bottom'].includes(target.value)){doc.columnAlignments=doc.columns.map((_,i)=>i===index?target.value:doc.columnAlignments?.[i] || 'flow');save();render();}return;}
    if(target.tagName==='SELECT' || target.type==='checkbox') {const entityField=target.dataset.seEntityField,kind=target.dataset.seEntityKind,refresh=(target.dataset.seTableSetting==='jiraSync') || (['links','tasks'].includes(kind) && ['jiraSync','statusVisible','linkId','type'].includes(entityField));if(applyInput(target)){if(target.closest('.se-inspector-body'))refreshInspector();else render();if(refresh)void refreshJiraStatuses();}return;}
    if(target.dataset.seTableSetting==='url'){void refreshJiraStatuses();return;}
    if(target.dataset.seEntityField==='url' && ['links','tasks'].includes(target.dataset.seEntityKind)){void refreshJiraStatuses();return;}
    if(['delta','note'].includes(target.dataset.seVizField)){refreshInspector();return;}
    if(target.type==='color'){if(target.closest('.se-inspector-body'))refreshInspector();else render();}
  }
  function setMessage(value,kind='info') {
    message=value;messageKind=kind;const el=container?.querySelector('[data-se-message]');
    if(el){el.textContent=value;el.hidden=!value;el.classList.toggle('is-error',kind==='error');el.setAttribute('role',kind==='error'?'alert':'status');}const modalMessage=container?.querySelector('[data-se-table-modal-message]');if(modalMessage){modalMessage.textContent=value;modalMessage.hidden=!value;modalMessage.classList.toggle('is-error',kind==='error');modalMessage.setAttribute('role',kind==='error'?'alert':'status');}
    fitCanvas();scheduleFit();
  }
  function changeLayout(layout,confirmed=false) {
    if(layout===doc.layout || !Object.hasOwn(layouts,layout))return;
    if(layouts[layout].length<doc.columns.length && !confirmed){const removed=(doc.columnAlignments || []).map((value,index)=>({value,index})).filter(entry=>entry.index>=layouts[layout].length && entry.value==='bottom').map(entry=>'колонка '+(entry.index+1));pendingConfirm={kind:'layout',value:layout,text:'Перенести элементы в новую сетку? Все тексты, группы и статусы сохранятся.'+(removed.length?' Настройка «Последний элемент внизу» будет удалена для позиций: '+removed.join(', ')+'. Сохранившиеся позиции сохранят свои настройки.':'')};render();return;}
    const count=layouts[layout].length;
    // Both existing two-column layouts change only widths; keep every item
    // and its order in its original column.
    const next=count===2 && doc.columns.length===2?doc.columns.map(column=>column.slice()):Array.from({length:count},()=>[]);
    if(!(count===2 && doc.columns.length===2)){
      const flat=doc.columns.flat();flat.forEach((item,i)=>{const index=flat.length?Math.min(count-1,Math.floor(i*count/flat.length)):0;next[index].push(item);});
    }
    const candidate={...doc,layout,columns:next};if(layout==='2')setColumnRatio(candidate,'half');
    if(doc.columnAlignments)candidate.columnAlignments=next.map((_,i)=>doc.columnAlignments[i] || 'flow');const checked=draw(document.createElement('canvas'),candidate);
    if(checked.problems.some(p=>p.label.includes('не помещается на слайде'))){setMessage('Сетка не изменена: элементы не помещаются. Сократите содержимое или удалите лишнее и повторите.','error');return;}
    doc=candidate;deck.slides.find(slide=>slide.id===deck.activeId).document=doc;setMessage('Разметка изменена; элементы не потеряны.');save();render();
  }
  function selectSlide(id,keepPreview=false) {
    if(sharedClient?.selected && id!==deck.activeId){setMessage('Сначала завершите редактирование слайда.','error');return;}
    const slide=deck.slides.find(value=>value.id===id);if(!slide || id===deck.activeId)return;
    deck.activeId=id;doc=slide.document;selected=null;activeTableRow=null;preview=keepPreview && preview;message='';if(shared)shared.lock=slide.lock || null;else save();render();
  }
  function addSlide(template) {
    const slide={id:uid(),document:newDoc(template)},index=deck.slides.findIndex(value=>value.id===deck.activeId);
    deck.slides.splice(index+1,0,slide);deck.activeId=slide.id;doc=slide.document;selected=null;activeTableRow=null;message='';save();render();
  }
  function saveFile(blob,name) {
    const url=URL.createObjectURL(blob),link=document.createElement('a');
    try {link.href=url;link.download=name;document.body.appendChild(link);link.click();}
    finally {link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
  }
  function readBackup(input) {
    const file=input.files?.[0];if(!file)return;
    const token=++backupReadToken;input.value='';
    if(pendingConfirm?.kind==='import'){pendingConfirm=null;render();}
    if(importDecisionPending()){setMessage('Сначала завершите сохранение выбранной копии, затем повторите загрузку файла.','error');return;}
    const reader=new FileReader();
    reader.onerror=()=>{if(token===backupReadToken)setMessage('Не удалось прочитать файл копии «'+file.name+'».','error');};
    reader.onload=()=>{
      if(token!==backupReadToken)return;
      if(importDecisionPending()){setMessage('Сначала завершите сохранение выбранной копии, затем повторите загрузку файла.','error');return;}
      try {
        const backup=JSON.parse(String(reader.result));
        const backupSchemas=[backup?.deck?.schema,...(Array.isArray(backup?.presentations)?backup.presentations.map(item=>item?.deck?.schema):[])],modern=backup?.format==='fcrm-slide-deck-backup-v3',legacy=backup?.format==='fcrm-slide-deck-backup';
        if(!backup || (!modern && !legacy) || !validDeck(backup.deck) || !validPresentations(backup) || !backupSchemas.every(schema=>modern?schema===3:[1,2].includes(schema)))throw new Error('invalid');
        const values=Array.isArray(backup.presentations)?backup.presentations.map(item=>({...item,deck:upgradeDeck(item.deck)})):[{id:'import',name:'Презентация',deck:upgradeDeck(backup.deck)}];
        pendingConfirm={kind:'import',value:{presentations:values,activePresentationId:backup.activePresentationId || 'import'},text:'Открыть файл «'+file.name+'» как отдельные презентации? Текущая презентация останется доступна в списке.'+corruptRecoveryDescription()};render();
      } catch(error) {setMessage('Файл копии не распознан. Текущая презентация не изменена.','error');}
    };
    reader.readAsText(file);
  }
  async function reloadSaved() {
    try {
      const database=await openDatabase(),record=await readDatabase(database);
      if(!record || !Number.isSafeInteger(record.revision) || !validDeck(record.deck) || !validPresentations(record))throw new Error('invalid');
      const keepCorruptBackup=corrupt && (corruptBackup!==null || recoverableRecordBackup!==null);
      preserveSourceCopy(source236PendingCopy);preserveSource237Copy(source237PendingCopy);adoptRecord(record);source236AckRaw=undefined;source236PendingCopy=null;source236Notice=null;source236Blocked=false;source236Error='';source236RecoverableBackup=null;source237AckRaw=undefined;source237PendingCopy=null;source237Notice=null;source237Blocked=false;source237Error='';source237RecoverableBackup=null;
      committedLegacyDigest=record.legacyDigest ?? null;desiredLegacyDigest=committedLegacyDigest;legacyNotice=null;legacyCheckError='';legacyCheckBlocked=false;
      try {const legacy=await readLegacySnapshot();if(legacy && (record.legacyDigest===undefined || legacy.digest!==record.legacyDigest)){legacyNotice=legacy;legacyCheckBlocked=true;}}
      catch(error){legacyCheckBlocked=true;legacyCheckError='Не удалось проверить старый черновик. Текущая презентация открыта, старую запись не изменяли.';}
      localRevision=0;savedRevision=0;saved=true;saveFailed=legacyCheckBlocked;conflict=false;corrupt=false;if(keepCorruptBackup)detachedCorruptBackup=true;
      storageError=legacyCheckBlocked?(legacyNotice?'Выберите, как поступить со старым черновиком, прежде чем сохранять презентацию.':legacyCheckError):'';
      selected=null;activeTableRow=null;render();checkSource236();checkSource237();
    } catch(error) {storageError='Не удалось загрузить сохранённую версию. Ваши изменения остаются в этом окне.';render();}
  }
  function recheckLegacy() {
    if(legacyRecheckPending)return legacyRecheckPending;
    legacyChecking=true;legacyCheckBlocked=true;legacyNotice=null;legacyCheckError='';
    if(!corrupt)storageError='Проверяем старый черновик. Изменения остаются в этом окне.';
    render();
    legacyRecheckPending=(async()=>{
      let resume=false;
      try {
        const legacy=await readLegacySnapshot();
        if(legacy && (corrupt || expectedRevision===0 || legacy.digest!==committedLegacyDigest)) {
          legacyNotice=legacy;legacyCheckBlocked=true;saveFailed=true;
          storageError=corrupt?corruptStatusText():'Выберите, как поступить со старым черновиком, прежде чем сохранять презентацию.';
        } else {
          legacyCheckBlocked=false;desiredLegacyDigest=legacy?.digest ?? null;
          if(!corrupt){saveFailed=false;storageError='';resume=true;}
        }
      } catch(error) {legacyNotice=null;legacyCheckBlocked=true;saveFailed=true;legacyCheckError='Не удалось проверить старый черновик. Текущая презентация и исходная запись не изменены.';if(!corrupt)storageError=legacyCheckError;}
      finally {legacyChecking=false;legacyRecheckPending=null;if(resume && localRevision>savedRevision)pumpSave();render();}
    })();
    return legacyRecheckPending;
  }
  function openProblem(target){
    const entity=target.dataset.seProblemEntity,kind=target.dataset.seProblemKind,owner=find(selected)?.item;if(!owner || !kind)return;
    if(kind==='badge')activeBadgeId=entity;else if(entity)activeEntityId=entity;inspectorTab=['events','activities','calendar','gantt'].includes(kind)?'planning':'content';
    const section=kind==='activities'?'gantt':kind==='events'?'calendar':kind;sectionState.set(sectionKey(owner,section),true);
    requestAnimationFrame(()=>{const body=container?.querySelector('.se-inspector-body'),node=(entity && body?.querySelector(kind==='badge'?'[data-se-badge-item="'+CSS.escape(entity)+'"]':'[data-se-entity="'+CSS.escape(entity)+'"]')) || body?.querySelector('[data-se-details="'+CSS.escape(section)+'"]');if(!body || !node)return;const area=body.getBoundingClientRect(),box=node.getBoundingClientRect();if(box.top<area.top)body.scrollTop-=area.top-box.top;else if(box.top>area.bottom-30)body.scrollTop+=box.top-area.top;});
  }
  function corruptRecoveryDescription() {
    if(!corrupt)return '';
    if(unsupportedRecord)return ' Исходную запись нельзя полностью представить в JSON; она не будет заменена, а сохранение в браузере заблокировано. Если доступно, до продолжения скачайте презентации из записи. После загрузки скачайте копию всех презентаций, чтобы сохранить текущие и загруженные правки.';
    if(corruptSource==='database')return ' Текущая повреждённая запись презентаций будет заменена после проверки и успешного сохранения. Чтобы сохранить исходную запись, отмените действие и нажмите «Скачать повреждённую презентацию». Старый черновик и исходные записи 3.5.236 и 3.5.237 не изменятся.';
    if(corruptSource==='legacy')return ' Запись старого черновика не изменится. После проверки и успешного сохранения будет создана запись текущих презентаций. Исходные записи 3.5.236 и 3.5.237 не изменятся.';
    return ' После проверки решение будет сохранено в текущей записи презентаций. Исходные записи 3.5.236 и 3.5.237 не изменятся.';
  }
  function onClick(event) {
    const target=event.target.closest('button,canvas');if(!target)return;
    if(target.dataset.seSharedAction){void sharedAction(target.dataset.seSharedAction,target.dataset.seSharedId);return;}
    if(shared && target.matches('[data-se-slide]')){selectSlide(target.dataset.seSlide);return;}
    if(shared && target.dataset.seAction==='slide-copy'){void sharedAction('duplicate');return;}
    if(shared && ['pdf','pptx'].includes(target.dataset.seAction) && !shared.exportReady){void sharedAction('export-'+target.dataset.seAction);return;}
    if(shared && target.dataset.seAction==='open-slide-manager'){slideManagerOpen=true;render();return;}
    if(shared && target.dataset.seAction==='close-slide-manager'){slideManagerOpen=false;render();return;}
    if(shared && ['slide-add','slide-cover','slide-up','slide-down','slide-delete'].includes(target.dataset.seAction)){void sharedAction(target.dataset.seAction);return;}
    if(shared && ['new','import-backup'].includes(target.dataset.seAction)){setMessage('Эта операция доступна только в локальных презентациях.','error');return;}
    if(shared && (!sharedClient?.selected || sharedError) && !['preview','preview-next','preview-previous','pdf','pptx','export-backup','refresh-jira-statuses','zoom-in','zoom-out','zoom-fit','toggle-layers'].includes(target.dataset.seAction)){event.preventDefault();return;}
    if(target.matches('[data-se-inspector-tab]')){inspectorTab=target.dataset.seInspectorTab;render();container.querySelector('[data-se-inspector-tab="'+CSS.escape(inspectorTab)+'"]')?.focus();return;}
    if(target.matches('[data-se-cover-position-preset]')){setCoverPosition(Number(target.dataset.seCoverPositionPreset));return;}
    if(target.matches('[data-se-slide]')){selectSlide(target.dataset.seSlide);return;}
    if(target.matches('[data-se-error-slide]')){selectSlide(target.dataset.seErrorSlide);selected=target.dataset.seErrorItem || null;selectedEntityId=target.dataset.seProblemEntity || null;selectedEntityKind=target.dataset.seProblemKind || null;openProblem(target);render();return;}
    if(target.matches('[data-se-layout]')){changeLayout(target.dataset.seLayout);return;}
    if(target.matches('[data-se-select]')){selected=target.dataset.seSelect;selectedEntityId=target.dataset.seProblemEntity || null;selectedEntityKind=target.dataset.seProblemKind || null;if(!selectedEntityId)activeEntityId=null;message='';openProblem(target);render();return;}
    if(target.matches('[data-se-canvas]')) {
      const rect=target.getBoundingClientRect(),x=(event.clientX-rect.left)*WIDTH/rect.width,y=(event.clientY-rect.top)*HEIGHT/rect.height;
      const hit=[...hits].reverse().find(box=>x>=box.x && x<=box.x+box.w && y>=box.y && y<=box.y+box.h);
      if(hit){selected=hit.id;selectedEntityId=hit.entityId || null;selectedEntityKind=hit.entityKind || null;if(hit.entityId){if(hit.entityKind==='badge')activeBadgeId=hit.entityId;else activeEntityId=hit.entityId;inspectorTab=['events','activities'].includes(hit.entityKind)?'planning':'content';const owner=find(selected)?.item,section=hit.entityKind==='events'?'calendar':hit.entityKind==='activities'?'gantt':hit.entityKind;if(owner)sectionState.set(sectionKey(owner,section),true);}else activeEntityId=null;render();if(hit.entityKind==='badge')requestAnimationFrame(()=>{const body=container?.querySelector('.se-inspector-body'),node=body?.querySelector('[data-se-badge-item="'+CSS.escape(hit.entityId)+'"]');if(body && node){node.scrollIntoView({block:'nearest'});node.querySelector('summary')?.focus({preventScroll:true});}});return;}
    }
    const action=target.dataset.seAction,found=find(selected);
    if(target.dataset.seVizAction && found?.item){const kind=target.dataset.seVizKind,v=found.item[kind],command=target.dataset.seVizAction;if(!['chart','metrics'].includes(kind) || !v)return;let table=analyticsRows(v.data),changed=true;
      if(command==='add-row'){if(table.length>=(kind==='chart'?61:24))return;table.push(Array(kind==='chart'?Math.max(2,...table.map(row=>row.length)):3).fill(''));}
      else if(command==='remove-row'){const i=Number(target.dataset.seVizIndex);if(!Number.isInteger(i)||i<0||i>=table.length||(kind==='chart' && i===0))return;table.splice(i,1);if(kind==='metrics' && v.colors)v.colors.splice(i,1);if(!table.length)table=[['','','']];}
      else if(command==='add-column' && kind==='chart'){const n=Math.max(...table.map(row=>row.length));if(n>=9)return;for(const [i,row] of table.entries()){while(row.length<n)row.push('');row.push(i===0?'Ряд '+n:'');}}
      else if(command==='remove-column' && kind==='chart'){const n=Math.max(...table.map(row=>row.length));if(n<=2)return;for(const row of table){while(row.length<n)row.push('');row.pop();}v.colors=v.colors.slice(0,n-2);if(v.widths)v.widths=v.widths.slice(0,n-2);if(v.seriesMarkers)v.seriesMarkers=v.seriesMarkers.slice(0,n-2);}
      else if(command==='apply-paste'){const raw=analyticsPasteDrafts.get(found.item.id+'|'+kind) || '',parsed=analyticsVisuals.rows(raw);if(raw.length>100000 || !parsed.length || parsed.length>(kind==='chart'?61:24) || parsed.some(row=>row.length>(kind==='chart'?9:3)) || (kind==='chart' && (parsed.length<2 || parsed[0].length<2))){setMessage(kind==='chart'?'Нужны заголовок, 1–8 рядов и 1–60 строк данных.':'Нужны 1–24 строки и не более трёх колонок.','error');return;}table=parsed;analyticsPasteDrafts.delete(found.item.id+'|'+kind);}
      else changed=false;
      if(changed){v.data=table.map(row=>row.join('\t')).join('\n');sectionState.set(sectionKey(found.item,kind),true);save();render();}return;
    }
    if(target.dataset.seEntityAction && found?.item){
      const kind=target.dataset.seEntityKind,values=entityList(found.item,kind),index=values.findIndex(value=>value.id===target.dataset.seEntityId),entity=values[index];if(!entity)return;
      if(target.dataset.seEntityAction==='delete'){pendingConfirm={kind:'entity-delete',itemId:found.item.id,entityKind:kind,entityId:entity.id,text:'Удалить этот элемент?'};render();return;}
      const next=index+(target.dataset.seEntityAction==='up'?-1:1);if(next>=0 && next<values.length){[values[index],values[next]]=[values[next],values[index]];activeEntityId=entity.id;save();render();}return;
    }
    if(target.dataset.seBadgeAction && found?.item.badges){
      const badges=found.item.badges,index=badges.findIndex(value=>value.id===target.dataset.seBadgeId),current=badges[index];if(!current)return;
      if(target.dataset.seBadgeAction==='delete'){pendingConfirm={kind:'badge-delete',itemId:found.item.id,badgeId:current.id,text:'Удалить этот бейдж?'};render();return;}
      const next=index+(target.dataset.seBadgeAction==='up'?-1:1);if(next>=0 && next<badges.length){[badges[index],badges[next]]=[badges[next],badges[index]];activeBadgeId=current.id;save();render();}return;
    }
    if(target.dataset.seCellHighlight && found?.item.tables){const table=found.item.tables.find(value=>value.id===target.dataset.seTableId),row=table?.rows.find(value=>value.id===target.dataset.seRowId),source=Number(target.dataset.seColumnIndex);if(!row || row.kind!=='item' || !table.gridColumns.some((col,i)=>tableColumnSource(col,i)===source))return;row.cellSettings ||= [];while(row.cellSettings.length<=source)row.cellSettings.push(null);const cell=row.cellSettings[source] ||= {};if(target.dataset.seCellHighlight==='clear')cell.inlineHighlights=[];else{const selector=target.dataset.seHighlightFrom==='grid'?'[data-se-modal-cell]':'[data-se-modal-panel]',field=[...container.querySelectorAll(selector)].find(node=>node.dataset.seModalRow===row.id && Number(node.dataset.seModalCell ?? node.dataset.seModalPanel)===source),start=field?.selectionStart ?? 0,end=field?.selectionEnd ?? 0;if(end<=start){setMessage('Сначала выделите текст в ячейке.','error');return;}const ranges=[...(cell.inlineHighlights || []),{start,end}].sort((a,b)=>a.start-b.start),merged=[];for(const range of ranges){const previous=merged.at(-1);if(previous && previous.end>=range.start)previous.end=Math.max(previous.end,range.end);else merged.push({...range});}if(merged.length>30){setMessage('Можно выделить не более 30 фрагментов в ячейке.','error');return;}cell.inlineHighlights=merged;}if(tableModal){tableModal.rowId=row.id;tableModal.source=source;}save();render();return;}
    if(target.dataset.seCellLinkAction && found?.item.tables){const table=found.item.tables.find(value=>value.id===target.dataset.seCellLinkTable),row=table?.rows.find(value=>value.id===target.dataset.seCellLinkRow),source=Number(target.dataset.seCellLinkSource),action=target.dataset.seCellLinkAction;if(!row || row.kind!=='item' || !table.gridColumns.some((col,i)=>tableColumnSource(col,i)===source))return;row.cellSettings ||= [];while(row.cellSettings.length<=source)row.cellSettings.push(null);const cell=row.cellSettings[source] ||= {};cell.links ||= [];if(action==='add'){if(cell.links.length>=20){setMessage('В ячейке может быть не более 20 ссылок.','error');return;}const link={id:uid(),type:'jira',label:'Новая ссылка',url:'',variant:'compact',appearance:'neutral',status:'',statusVisible:true,statusColorMode:'inherit',labelWeight:400,statusWeight:400};cell.links.push(link);if(tableModal)tableModal.linkId=link.id;}else{const index=cell.links.findIndex(link=>link.id===target.dataset.seEntityId);if(index<0)return;if(action==='delete'){pendingConfirm={kind:'cell-link-delete',itemId:found.item.id,tableId:table.id,rowId:row.id,source,entityId:cell.links[index].id,text:'Удалить ссылку из ячейки?'};render();return;}const next=index+(action==='up'?-1:action==='down'?1:0);if(next>=0 && next<cell.links.length && next!==index)[cell.links[index],cell.links[next]]=[cell.links[next],cell.links[index]];}save();render();return;}
    if(target.dataset.seTableColumnMove && found?.item.tables){const table=found.item.tables.find(value=>value.id===target.dataset.seTableId),index=Number(target.dataset.seColumnIndex),next=index+(target.dataset.seTableColumnMove==='left'?-1:1);if(table && moveTableColumn(table,index,next)){save();render();}return;}
    if(target.dataset.seTableRowAction && found?.item.tables) {
      const table=found.item.tables.find(value=>value.id===target.dataset.seTableId);if(!table)return;
      const rows=table.rows,index=rows.findIndex(row=>row.id===target.dataset.seRowId),row=rows[index];
      if(!row)return;
      if(target.dataset.seTableRowAction==='delete'){pendingConfirm={kind:'table-row-delete',itemId:found.item.id,tableId:table.id,rowId:row.id,text:'Удалить эту строку таблицы?'};render();return;}
      const next=index+(target.dataset.seTableRowAction==='up'?-1:1);
      if(next>=0 && next<rows.length){[rows[index],rows[next]]=[rows[next],rows[index]];activeTableRow=row.id;save();render();}return;
    }
    if(target.dataset.seTableAction && found?.item.tables){
      const tables=found.item.tables,index=tables.findIndex(table=>table.id===target.dataset.seTableId),next=index+(target.dataset.seTableAction==='up'?-1:1);
      if(index>=0 && next>=0 && next<tables.length){[tables[index],tables[next]]=[tables[next],tables[index]];save();render();}return;
    }
    if(action==='cancel-confirm'){if(pendingConfirm?.kind==='import')backupReadToken++;pendingConfirm=null;render();return;}
    if(action==='accept-confirm') {
      const pending=pendingConfirm,transferTarget=container.querySelector('[data-se-transfer-target]')?.value;pendingConfirm=null;confirmReturnFocus='';
      if(pending?.kind==='slide-transfer'){if(!transferBetweenSlides(pending.transfer,transferTarget)){setMessage('Не удалось перенести элемент. Выберите место ещё раз.','error');render();}return;}
      if(pending?.kind==='layout'){changeLayout(pending.value,true);render();return;}
      if(pending?.kind==='legacy-recover-blocked' && source236Blocked && !legacyChecking && !legacyCheckError){recoverBlockedLegacy(pending.raw);return;}
      if((pending?.kind==='source236-copy' || pending?.kind==='source236-skip') && !source236DecisionPending){chooseSource236(pending.kind==='source236-copy'?'copy':'skip',pending.raw,pending.record);return;}
      if((pending?.kind==='source237-copy' || pending?.kind==='source237-skip') && !source237DecisionPending){chooseSource237(pending.kind==='source237-copy'?'copy':'skip',pending.raw,pending.record);return;}
      if(pending?.kind==='legacy-recover' && corrupt && !legacyChecking && !legacyCheckError && legacyNotice?.document){
        const notice=legacyNotice,restored=upgradeDocument(notice.document),slide={id:uid(),document:restored};
        if(localRevision===0){doc=restored;firstSlide=slide;deck={schema:3,activeId:slide.id,slides:[slide]};}
        else {deck.slides.push(slide);deck.activeId=slide.id;doc=restored;}
        selected=null;activeTableRow=null;corruptRecoveryApproved=true;legacyCheckBlocked=false;legacyCheckError='';desiredLegacyDigest=notice.digest;
        notice.state='pending';notice.decision='restored';save();render();return;
      }
      if(pending?.kind==='delete'){const chosen=find(pending.value);if(chosen){chosen.list.splice(chosen.index,1);selected=chosen.parent?.id || null;save();}render();return;}
      if(pending?.kind==='new'){
        if(recoveryDecisionPending()){setMessage('Сначала завершите сохранение выбранной копии.','error');render();return;}
        const keepCurrent=recoveryHasChanges(),nextDoc=newDoc(),nextSlide={id:uid(),document:nextDoc},nextDeck={schema:3,activeId:nextSlide.id,slides:[nextSlide]};
        if(keepCurrent){const base=uid();let id=base,index=1;while(presentations.some(item=>item.id===id))id=base+'-'+index++;presentations.push({id,name:'Новая презентация',deck:nextDeck});activePresentationId=id;}
        else {const active=presentations.find(item=>item.id===activePresentationId);if(active)active.deck=nextDeck;else {activePresentationId='main';presentations=[{id:'main',name:'Основная презентация',deck:nextDeck}];}}
        corruptRecoveryApproved=true;storageError='';doc=nextDoc;firstSlide=nextSlide;deck=nextDeck;
        selected=null;saved=false;saveFailed=false;message='Создана новая презентация';save();render();return;
      }
      if(pending?.kind==='cell-link-delete'){const item=find(pending.itemId)?.item,table=item?.tables?.find(value=>value.id===pending.tableId),row=table?.rows.find(value=>value.id===pending.rowId),cell=row?.cellSettings?.[pending.source];if(cell?.links){cell.links=cell.links.filter(link=>link.id!==pending.entityId);save();}render();return;}
      if(pending?.kind==='table-row-delete'){const item=find(pending.itemId)?.item,table=item?.tables?.find(value=>value.id===pending.tableId);if(table){table.rows=table.rows.filter(row=>row.id!==pending.rowId);save();}render();return;}
      if(pending?.kind==='badge-delete'){const item=find(pending.itemId)?.item;if(item?.badges){item.badges=item.badges.filter(value=>value.id!==pending.badgeId);save();}render();return;}
      if(pending?.kind==='entity-delete'){const item=find(pending.itemId)?.item,values=item?entityList(item,pending.entityKind):[],index=values.findIndex(value=>value.id===pending.entityId);if(index>=0){values.splice(index,1);save();}render();return;}
      if(pending?.kind==='plan-delete'){const item=find(pending.itemId)?.item;if(item && ['calendar','gantt','chart','metrics','kpi'].includes(pending.plan)){delete item[pending.plan];analyticsPasteDrafts.delete(item.id+'|'+pending.plan);save();}render();return;}
      if(pending?.kind==='table-delete'){const item=find(pending.itemId)?.item;if(item?.tables){item.tables=item.tables.filter(table=>table.id!==pending.tableId);save();}render();return;}
      if(pending?.kind==='slide-delete'){
        const index=deck.slides.findIndex(slide=>slide.id===pending.value);
        if(index>=0 && deck.slides.length>1){deck.slides.splice(index,1);const next=deck.slides[Math.min(index,deck.slides.length-1)];deck.activeId=next.id;doc=next.document;selected=null;save();}render();return;
      }
      if(pending?.kind==='reload-saved'){reloadSaved();return;}
      if(pending?.kind==='import'){
        if(conflict){setMessage('Сначала загрузите сохранённую версию после скачивания своей копии.','error');render();return;}
        if(importDecisionPending()){setMessage('Сначала завершите сохранение выбранной копии, затем повторите загрузку файла.','error');render();return;}
        if(!unsupportedRecord){if(corrupt)corruptRecoveryApproved=true;saveFailed=false;storageError='';}
        syncPresentation();let activeCopy=null;
        for(const entry of pending.value.presentations){const copy={id:uid(),name:'Загруженная копия: '+(entry.name || 'Презентация'),deck:entry.deck};presentations.push(copy);if(entry.id===pending.value.activePresentationId)activeCopy=copy;}
        if(!activeCopy)return;activePresentationId=activeCopy.id;deck=activeCopy.deck;doc=deck.slides.find(slide=>slide.id===deck.activeId).document;selected=null;activeTableRow=null;save();render();return;
      }
    }
    if(action==='retry'){retrySave();return;}
    if(action==='open-cell-link' && found){const table=found.item.tables?.find(value=>value.id===target.dataset.seCellLinkTable),row=table?.rows.find(value=>value.id===target.dataset.seCellLinkRow),link=row?.cellSettings?.[Number(target.dataset.seCellLinkSource)]?.links?.find(value=>value.id===target.dataset.seEntityId);try{const url=linkVisuals.safeUrl(link?.url || '');window.open(url,'_blank','noopener,noreferrer');}catch(error){setMessage('Ссылка не открыта: '+(error.message || 'проверьте адрес HTTP(S).'),'error');}return;}
    if(action==='open-entity' && found){
      const kind=target.dataset.seEntityKind,entity=entityList(found.item,kind).find(value=>value.id===target.dataset.seEntityId);
      let raw=entity?.url || '';if(kind==='tasks' && entity?.linkId)raw=allSlideLinks().find(link=>link.id===entity.linkId)?.url || '';
      try{const url=linkVisuals.safeUrl(raw);window.open(url,'_blank','noopener,noreferrer');}catch(error){setMessage('Ссылка не открыта: '+(error.message || 'проверьте адрес HTTP(S).'),'error');}return;
    }
    if(action==='inspector-narrow' || action==='inspector-widen' || action==='inspector-reset'){if(action==='inspector-reset'){inspectorWidth=320;applyInspectorWidth();storeUiPreferences();}else setInspectorWidth(Math.min(inspectorWidth,inspectorMaximum())+(action==='inspector-widen'?16:-16));return;}
    if(action==='legacy-recover' && source236Blocked && !legacyChecking && !legacyCheckError && legacyNotice?.document){pendingConfirm={kind:'legacy-recover-blocked',raw:legacyNotice.raw,text:'Восстановить старый черновик? Уже сделанные правки останутся отдельным слайдом. Затем выберите, как поступить с повреждённой презентацией 3.5.236.'};render();return;}
    if(action==='source237-recheck'){if(source237Blocked)retrySource236();else checkSource237();return;}
    if(action==='source237-export-pending'){const item=source237Recovery.find(value=>value.id===target.dataset.seRecoveryId);if(item){saveFile(new Blob([JSON.stringify(source237Backup(item),null,2)],{type:'application/json'}),'FCRM-презентации-3.5.237-несохранённая-копия.json');item.downloaded=true;render();}return;}
    if(action==='source237-export' && source237Notice){saveFile(new Blob([source237Notice.raw],{type:'application/json'}),'FCRM-презентации-3.5.237-исходная-запись.json');return;}
    if(action==='source237-export-recoverable' && source237RecoverableBackup){saveFile(new Blob([source237RecoverableBackup],{type:'application/json'}),'FCRM-презентации-из-записи-3.5.237.json');return;}
    if((action==='source237-copy' || action==='source237-skip') && source237Notice?.state==='available' && !source237DecisionPending){
      pendingConfirm={kind:action,raw:source237Notice.raw,record:source237Notice.record,text:(action==='source237-copy'?'Открыть изменения 3.5.237 как отдельные презентации? Текущие презентации и исходная версия сохранятся.':'Не переносить эту версию 3.5.237? Исходные презентации останутся доступными.')+corruptRecoveryDescription()};render();return;
    }
    if(action==='source236-recheck'){if(source236Blocked)retrySource236();else checkSource236();return;}
    if(action==='source236-export-pending'){const item=source236Recovery.find(value=>value.id===target.dataset.seRecoveryId);if(item){saveFile(new Blob([JSON.stringify({format:'fcrm-slide-deck-backup-v3',deck:item.deck},null,2)],{type:'application/json'}),'FCRM-несохранённая-копия-'+(item.origin || '3.5.236')+'.json');item.downloaded=true;render();}return;}
    if(action==='source236-export' && source236Notice){saveFile(new Blob([source236Notice.raw],{type:'application/json'}),'FCRM-презентация-3.5.236-исходная.json');return;}
    if(action==='source236-export-recoverable' && source236RecoverableBackup){saveFile(new Blob([source236RecoverableBackup],{type:'application/json'}),'FCRM-презентация-из-записи-3.5.236.json');return;}
    if((action==='source236-copy' || action==='source236-skip') && source236Notice?.state==='available' && !source236DecisionPending){
      pendingConfirm={kind:action,raw:source236Notice.raw,record:source236Notice.record,text:(action==='source236-copy'?'Открыть изменения 3.5.236 как отдельную презентацию? Текущая презентация и исходная версия сохранятся.':'Не переносить эту версию 3.5.236? Исходная презентация останется доступна.')+corruptRecoveryDescription()};render();return;
    }
    if(action==='legacy-recover' && corrupt && !legacyChecking && !legacyCheckError && legacyNotice?.document){pendingConfirm={kind:'legacy-recover',text:'Восстановить старый черновик? Уже сделанные правки останутся отдельным слайдом.'+corruptRecoveryDescription()};render();return;}
    if(action==='legacy-recheck'){recheckLegacy();return;}
    if(action==='legacy-export' && legacyNotice){saveFile(new Blob([legacyNotice.raw],{type:'application/json'}),'FCRM-старый-черновик.json');return;}
    if((action==='legacy-add' || action==='legacy-skip') && !legacyChecking && !legacyCheckError && legacyNotice && legacyNotice.state==='available'){
      const notice=legacyNotice;
      if(action==='legacy-add' && notice.document){
        const slide={id:uid(),document:upgradeDocument(notice.document)};
        deck.slides.push(slide);deck.activeId=slide.id;doc=slide.document;selected=null;activeTableRow=null;
      }
      desiredLegacyDigest=notice.digest;notice.state='pending';notice.decision=action==='legacy-add'?'added':'skipped';legacyCheckBlocked=false;save();render();return;
    }
    if(action==='export-corrupt' && corruptBackup!==null){saveFile(new Blob([corruptBackup],{type:'application/json'}),corruptSource==='legacy'?'FCRM-старый-черновик.json':'FCRM-повреждённая-презентация.json');corruptBackupDownloaded=true;if(detachedCorruptBackup)render();return;}
    if(action==='export-recoverable-record' && recoverableRecordBackup!==null){saveFile(new Blob([recoverableRecordBackup],{type:'application/json'}),'FCRM-презентации-из-записи.json');corruptBackupDownloaded=true;if(detachedCorruptBackup)render();return;}
    if(action==='zoom-in' || action==='zoom-out' || action==='zoom-fit'){
      canvasZoom=action==='zoom-fit'?1:Math.max(1,Math.min(3,Math.round((canvasZoom+(action==='zoom-in'?.25:-.25))*100)/100));
      storeUiPreferences();render();return;
    }
    if(action==='export-backup'){
      if(shared){const snapshot={format:'fcrm-slide-deck-backup-v3',deck};saveFile(new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'}),'FCRM-общая-презентация.json');return;}
      try {
        syncPresentation();
        const serialized=JSON.stringify({format:'fcrm-slide-deck-backup-v3',deck,presentations,activePresentationId},null,2),copy=JSON.parse(serialized);
        if(!validDeck(copy.deck) || !validPresentations(copy) || copy.deck.schema!==3 || !copy.presentations.every(item=>item.deck.schema===3))throw new Error('invalid backup');
        saveFile(new Blob([serialized],{type:'application/json'}),'FCRM-презентации-копия.json');
        setMessage('Копия всех презентаций передана браузеру для скачивания.');
      } catch(error) {setMessage('Не удалось подготовить копию презентаций. Ваши данные в редакторе не изменены.','error');}
      return;
    }
    if(action==='import-backup'){container.querySelector('[data-se-import]')?.click();return;}
    if(action==='reload-saved'){pendingConfirm={kind:'reload-saved',text:'Загрузить сохранённую версию? Сначала скачайте свою копию: несохранённые изменения в этом окне будут заменены.'};render();return;}
    if(action==='new-after-corrupt'){
      if(recoveryDecisionPending()){setMessage('Сначала завершите сохранение выбранной копии.','error');return;}
      const current=recoveryHasChanges()?' Текущие презентации и несохранённые правки останутся доступны отдельно.':'';
      pendingConfirm={kind:'new',text:'Начать новую презентацию?'+current+(corruptSource==='legacy'?' Старый черновик останется без изменений; при успешном сохранении будет создана запись текущих презентаций. При необходимости сначала скачайте исходный черновик.':' При успешном сохранении текущая повреждённая запись презентаций будет заменена. При необходимости сначала скачайте её исходное содержимое. Исходные записи 3.5.236, 3.5.237 и старый черновик не изменятся.')};render();return;
    }
    if(action==='open-add-modal'){addModalOpen=true;render();container.querySelector('[data-se-add-type]')?.focus();return;}
    if(action==='close-add-modal'){addModalOpen=false;render();container.querySelector('[data-se-action="open-add-modal"]')?.focus();return;}
    if(action==='open-layout-modal'){layoutModalOpen=true;render();container.querySelector('[data-se-layout-select]')?.focus();return;}
    if(action==='close-layout-modal'){layoutModalOpen=false;render();container.querySelector('[data-se-action="open-layout-modal"]')?.focus();return;}
    if(action==='toggle-layers'){layersHidden=!layersHidden;render();container.querySelector('[data-se-action="toggle-layers"]')?.focus();return;}
    if(action==='open-slide-manager'){slideManagerOpen=true;render();container.querySelector('[data-se-action="close-slide-manager"]')?.focus();return;}
    if(action==='close-slide-manager'){slideManagerOpen=false;render();container.querySelector('[data-se-action="open-slide-manager"]')?.focus();return;}
    if(action==='preview'){preview=!preview;render();if(preview)refreshJiraStatuses();return;}
    if(action==='refresh-jira-statuses'){refreshJiraStatuses(true);return;}
    if(action==='preview-previous' || action==='preview-next'){const index=deck.slides.findIndex(slide=>slide.id===deck.activeId),next=deck.slides[index+(action==='preview-next'?1:-1)];if(next)selectSlide(next.id,true);return;}
    if(action==='slide-add'){addSlide('content');return;}
    if(action==='slide-cover'){addSlide('cover');return;}
    if(action==='slide-copy'){
      const index=deck.slides.findIndex(slide=>slide.id===deck.activeId),copy={id:uid(),document:duplicateValue(doc)};
      deck.slides.splice(index+1,0,copy);deck.activeId=copy.id;doc=copy.document;selected=null;save();render();return;
    }
    if(action==='slide-up' || action==='slide-down') {
      const index=deck.slides.findIndex(slide=>slide.id===deck.activeId),next=index+(action==='slide-up'?-1:1);
      if(next>=0 && next<deck.slides.length){[deck.slides[index],deck.slides[next]]=[deck.slides[next],deck.slides[index]];save();render();}return;
    }
    if(action==='slide-delete' && deck.slides.length>1){pendingConfirm={kind:'slide-delete',value:deck.activeId,text:'Удалить текущий слайд со всем содержимым?'};render();return;}
    if(action==='add') {
      const type=container.querySelector('[data-se-add-type]').value,col=Number(container.querySelector('[data-se-add-column]').value);
      if(!['group','text','card','chart','metrics','kpi','image','calendar'].includes(type) || !doc.columns[col])return;
      const special=['chart','metrics','kpi'].includes(type),item=createItem(special?'card':type);if(special){item[type]=type==='chart'?newChart():type==='metrics'?newMetrics():newKpi();item.title=type==='chart'?'График':type==='metrics'?'Показатели':'KPI';inspectorTab='analytics';sectionState.set(sectionKey(item,type),true);}doc.columns[col].push(item);selected=item.id;addModalOpen=false;message='';save();render();return;
    }
    if(['add-island','add-accent-child','add-group-child','add-chart-child','add-metrics-child','add-kpi-child'].includes(action) && found?.item.type==='group') {
      if(found.depth>=31){setMessage('Достигнута допустимая глубина вложенности.','error');return;}
      const special=action==='add-chart-child'?'chart':action==='add-metrics-child'?'metrics':action==='add-kpi-child'?'kpi':'',type=special?'island':action==='add-island'?'island':action==='add-accent-child'?'accent':'group',item=createItem(type);
      if(special){item[special]=special==='chart'?newChart():special==='metrics'?newMetrics():newKpi();item.title=special==='chart'?'График':special==='metrics'?'Показатели':'KPI';inspectorTab='analytics';sectionState.set(sectionKey(item,special),true);}found.item.children.push(item);selected=item.id;save();render();return;
    }
    if(action==='duplicate-item' && found){const copy=duplicateValue(found.item);found.list.splice(found.index+1,0,copy);selected=copy.id;save();render();return;}
    if((action==='up'||action==='down') && found) {
      const next=found.index+(action==='up'?-1:1);
      if(next>=0 && next<found.list.length){[found.list[found.index],found.list[next]]=[found.list[next],found.list[found.index]];save();render();}return;
    }
    if(action==='delete' && found){pendingConfirm={kind:'delete',value:found.item.id,text:found.item.type==='group'?'Удалить группу «'+found.item.title+'» вместе со всеми вложенными элементами?':'Удалить элемент «'+found.item.title+'»?'};render();return;}
    if(action==='add-speaker' && doc.template==='cover'){doc.coverExtraSpeakers ||= [];if(doc.coverExtraSpeakers.length<5){doc.coverExtraSpeakers.push({id:uid(),name:'',description:'',avatar:'',avatarName:''});save();render();}return;}
    if(action==='remove-speaker' && doc.template==='cover'){const person=(doc.coverExtraSpeakers || []).find(p=>p.id===target.dataset.seSpeakerId);if(person){imageRequests.set(person,(imageRequests.get(person)||0)+1);doc.coverExtraSpeakers=doc.coverExtraSpeakers.filter(p=>p!==person);save();render();}return;}
    if(action==='remove-speaker-avatar' && doc.template==='cover'){const person=(doc.coverExtraSpeakers || []).find(p=>p.id===target.dataset.seSpeakerId);if(person){imageRequests.set(person,(imageRequests.get(person)||0)+1);person.avatar='';person.avatarName='';save();render();}return;}
    if(action==='remove-cover-avatar' && doc.template==='cover'){imageRequests.set(doc,(imageRequests.get(doc)||0)+1);doc.coverAvatar='';doc.coverAvatarName='';save();render();return;}
    if(action==='remove-image' && found){imageRequests.set(found.item,(imageRequests.get(found.item)||0)+1);found.item.image='';found.item.imageName='';save();render();return;}
    if((action==='add-badge' || action==='add-badge-section') && found){inspectorTab='content';found.item.badges ||= [];const current={...badge(),id:uid(),enabled:true,colorMode:'inherit'},ownerId=found.item.id;found.item.badges.push(current);activeBadgeId=current.id;sectionState.set(sectionKey(found.item,'badge'),true);save();render();requestAnimationFrame(()=>{if(selected!==ownerId || activeBadgeId!==current.id)return;const body=container?.querySelector('.se-inspector-body'),field=body?.querySelector('[data-se-badge-id="'+CSS.escape(current.id)+'"][data-se-badge="text"]');if(!body || !field)return;field.focus({preventScroll:true});const area=body.getBoundingClientRect(),box=field.getBoundingClientRect();if(box.top<area.top)body.scrollTop-=area.top-box.top;else if(box.bottom>area.bottom)body.scrollTop+=box.bottom-area.bottom+8;});return;}
    if((action==='add-link' || action==='add-task') && found){
      const kind=action==='add-link'?'links':'tasks';found.item[kind] ||= [];
      const entity=kind==='links'?{id:uid(),type:'jira',label:'Новая ссылка',url:'',status:'',statusVisible:true,statusColorMode:'inherit',labelWeight:400,statusWeight:400}:{id:uid(),label:'Новая задача',status:'В работе',url:'',linkId:'',showNumber:true,contentLayout:'vertical',fcrmSlideEditorTaskStatus:{kind:TASK_STATUS_KIND,value:'badge'},labelWeight:400,statusWeight:400};
      found.item[kind].push(entity);activeEntityId=entity.id;sectionState.set(sectionKey(found.item,kind),true);save();render();return;
    }
    if(['add-chart','add-metrics','add-kpi'].includes(action) && found){const kind=action.slice(4);if(!found.item[kind])found.item[kind]=kind==='chart'?newChart():kind==='metrics'?newMetrics():newKpi();inspectorTab='analytics';sectionState.set(sectionKey(found.item,kind),true);save();render();return;}
    if(['delete-chart','delete-metrics','delete-kpi'].includes(action) && found){const kind=action.slice(7),names={chart:'график',metrics:'блок показателей',kpi:'KPI-карточку'};pendingConfirm={kind:'plan-delete',itemId:found.item.id,plan:kind,text:'Удалить '+names[kind]+' со всеми данными?'};render();return;}
    if((action==='add-gantt' || action==='add-calendar') && found){const kind=action==='add-gantt'?'gantt':'calendar';if(!found.item[kind])found.item[kind]=kind==='gantt'?newGantt():newCalendar();sectionState.set(sectionKey(found.item,kind),true);save();render();return;}
    if((action==='add-activity' || action==='add-event') && found){
      const kind=action==='add-activity'?'activities':'events',plan=kind==='activities'?found.item.gantt:found.item.calendar;if(!plan)return;
      const entity=kind==='activities'?{id:uid(),label:'Новая активность',start:plan.start,end:plan.start,color:'#2559F6',colorMode:'inherit',labelWeight:400}:{id:uid(),label:'Новое событие',start:localToday(),end:'',color:'#2559F6',colorMode:'inherit',labelWeight:400,dateWeight:weight(plan.axisWeight,400)};
      plan[kind].push(entity);activeEntityId=entity.id;sectionState.set(sectionKey(found.item,kind==='activities'?'gantt':'calendar'),true);save();render();return;
    }
    if((action==='delete-gantt' || action==='delete-calendar') && found){const plan=action==='delete-gantt'?'gantt':'calendar';pendingConfirm={kind:'plan-delete',itemId:found.item.id,plan,text:'Удалить '+(plan==='gantt'?'Гант':'календарь')+' со всеми записями?'};render();return;}
    if(action==='table-modal-open' && found?.item.tables){const table=found.item.tables.find(value=>value.id===target.dataset.seTableId);if(!table?.gridColumns)return;tableModal={itemId:found.item.id,tableId:table.id,rowId:table.rows.find(row=>row.kind==='item')?.id || '',source:tableColumnSource(table.gridColumns[0],0)};render();container.querySelector('.se-table-modal [data-se-modal-cell]')?.focus();return;}
    if(action==='table-modal-fullscreen' && tableModal){tableModal.fullscreen=!tableModal.fullscreen;const backdrop=target.closest('.se-modal-backdrop');backdrop?.classList.toggle('se-table-fullscreen',tableModal.fullscreen);target.textContent=tableModal.fullscreen?'Обычный размер':'На весь экран';target.setAttribute('aria-pressed',String(tableModal.fullscreen));return;}
    if(action==='table-modal-close'){tableModal=null;render();return;}
    if(action==='add-table' && found){found.item.tables ||= [];const column=()=>({title:'',type:'text',color:'#2559F6'}),table={id:uid(),layout:'single',rows:[],gridColumns:[column(),column()]};found.item.tables.push(table);sectionState.set(sectionKey(found.item,'table'),true);sectionState.set(sectionKey(found.item,'table-'+table.id),true);tableModal={itemId:found.item.id,tableId:table.id,rowId:'',source:0};save();render();return;}
    if(action==='table-paste' && found?.item.tables){const table=found.item.tables.find(value=>value.id===target.dataset.seTableId);if(!table)return;let parsed;try{parsed=parseTableClipboard(analyticsPasteDrafts.get(found.item.id+'|table|'+table.id) || '');const header=!!(target.closest('.se-table-modal') || container).querySelector('[data-se-table-paste-header="'+CSS.escape(table.id)+'"]')?.checked;if(header && table.gridColumns?.some(col=>col.title.trim()))throw new Error('Сначала очистите существующие заголовки или вставьте данные без заголовков.');const width=Math.max(2,...parsed.map(row=>row.length));if(!table.gridColumns)table.gridColumns=Array.from({length:width},()=>({title:'',type:'text',color:'#2559F6'}));while(table.gridColumns.length<width){table.gridColumns.forEach((col,i)=>{if(col.source===undefined)col.source=i;});const used=new Set(table.gridColumns.map(col=>col.source)),source=[0,1,2,3,4,5].find(i=>!used.has(i));table.gridColumns.push({title:'',type:'text',color:'#2559F6',source});}table.layout='single';if(header){const titles=parsed.shift();titles.forEach((value,i)=>{table.gridColumns[i].title=value;});}for(const values of parsed){const row=createTableRow('item'),raw=Array(6).fill('');values.forEach((value,i)=>{raw[tableColumnSource(table.gridColumns[i],i)]=value;});row.number=raw[0];row.text=raw[1];row.extraCells=raw.slice(2,Math.max(2,...table.gridColumns.map((col,i)=>tableColumnSource(col,i)+1)));table.rows.push(row);}analyticsPasteDrafts.delete(found.item.id+'|table|'+table.id);sectionState.set(sectionKey(found.item,'table'),true);save();render();setMessage('Добавлено строк: '+parsed.length+'.');}catch(error){setMessage(error.message,'error');}return;}
    if(['table-enable-columns','table-add-column','table-remove-column'].includes(action) && found?.item.tables){const table=found.item.tables.find(value=>value.id===target.dataset.seTableId);if(!table)return;const column=()=>({title:'',type:'text',color:'#2559F6'});if(action==='table-enable-columns'){table.gridColumns=[column(),column()];table.layout='single';}else if(action==='table-add-column' && table.gridColumns?.length<6){table.gridColumns.forEach((col,i)=>{if(col.source===undefined)col.source=i;});const used=new Set(table.gridColumns.map(col=>col.source)),source=[0,1,2,3,4,5].find(i=>!used.has(i));table.gridColumns.push({...column(),source});}else if(action==='table-remove-column' && table.gridColumns?.length>2){const last=table.gridColumns.length-1,source=tableColumnSource(table.gridColumns[last],last);if(source<2){setMessage('Базовые столбцы нельзя удалить. Переместите дополнительный столбец в конец.','error');return;}const index=source-2;if(table.rows.some(row=>{const cell=row.cellSettings?.[index+2];return String(row.extraCells?.[index] || '').trim() || String(cell?.accent || '').trim() || String(cell?.note || '').trim() || String(cell?.url || '').trim() || cell?.jiraSync || cell?.links?.length || cell?.inlineHighlights?.length;})){setMessage('Сначала очистите значения, акценты, примечания и ссылки последнего столбца и выключите синхронизацию.','error');return;}table.gridColumns.pop();for(const row of table.rows){if(row.extraCells && index<row.extraCells.length)row.extraCells[index]='';if(row.cellSettings && source<row.cellSettings.length)row.cellSettings[source]=null;}}sectionState.set(sectionKey(found.item,'table'),true);save();render();return;}
    if((action==='table-add-item'||action==='table-add-section') && found?.item.tables){const table=found.item.tables.find(value=>value.id===target.dataset.seTableId);if(!table)return;const row=createTableRow(action==='table-add-item'?'item':'section');table.rows.push(row);activeTableRow=row.id;if(tableModal?.tableId===table.id && row.kind==='item')tableModal.rowId=row.id;save();render();return;}
    if(action==='delete-table' && found?.item.tables){pendingConfirm={kind:'table-delete',itemId:found.item.id,tableId:target.dataset.seTableId,text:'Удалить таблицу со всеми её строками?'};render();return;}
    if(action==='pdf'){exportPdf();}
    if(action==='pptx'){exportPowerPoint();}
  }
  function readSpeakerAvatar(input) {
    const file=input.files?.[0],documentValue=doc,person=(doc.coverExtraSpeakers || []).find(p=>p.id===input.dataset.seSpeakerAvatar),presentationId=activePresentationId,slideId=deck.activeId;if(!file || !person)return;
    const token=(imageRequests.get(person)||0)+1;imageRequests.set(person,token);
    const current=()=>imageRequests.get(person)===token && activePresentationId===presentationId && deck.activeId===slideId && doc===documentValue && (doc.coverExtraSpeakers || []).includes(person);
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>1024*1024){setMessage('Выберите PNG, JPEG или WebP размером не больше 1 МБ.','error');input.value='';return;}
    const reader=new FileReader();reader.onerror=()=>{if(current())setMessage('Не удалось прочитать изображение.','error');};reader.onload=()=>{if(!current())return;const url=String(reader.result),test=new Image();test.onerror=()=>{if(current())setMessage('Не удалось открыть это изображение.','error');};test.onload=()=>{if(!current())return;person.avatar=url;person.avatarName=file.name;images.set(url,{img:test,ready:true,failed:false,promise:Promise.resolve(true)});setMessage('Аватар добавлен локально');save();render();};test.src=url;};reader.readAsDataURL(file);
  }
  function readCoverAvatar(input) {
    const file=input.files?.[0],documentValue=doc,presentationId=activePresentationId,slideId=deck.activeId;if(!file || documentValue.template!=='cover')return;
    const token=(imageRequests.get(documentValue)||0)+1;imageRequests.set(documentValue,token);
    const current=()=>imageRequests.get(documentValue)===token && activePresentationId===presentationId && deck.activeId===slideId && doc===documentValue;
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>1024*1024){setMessage('Выберите PNG, JPEG или WebP размером не больше 1 МБ.','error');input.value='';return;}
    const reader=new FileReader();reader.onerror=()=>{if(current())setMessage('Не удалось прочитать изображение.','error');};
    reader.onload=()=>{if(!current())return;const url=String(reader.result),test=new Image();test.onerror=()=>{if(current())setMessage('Не удалось открыть это изображение.','error');};test.onload=()=>{if(!current())return;documentValue.coverAvatar=url;documentValue.coverAvatarName=file.name;images.set(url,{img:test,ready:true,failed:false,promise:Promise.resolve(true)});setMessage('Аватар добавлен локально');save();render();};test.src=url;};reader.readAsDataURL(file);
  }
  function readImage(input) {
    const file=input.files?.[0],found=find(selected);if(!file||!found)return;
    const item=found.item,token=(imageRequests.get(item)||0)+1;imageRequests.set(item,token);
    const current=()=>imageRequests.get(item)===token && containsItem(item);
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>1024*1024){setMessage('Выберите PNG, JPEG или WebP размером не больше 1 МБ.','error');input.value='';return;}
    const imageSectionKey=sectionKey(item,'image'),reader=new FileReader();
    reader.onerror=()=>{if(current())setMessage('Не удалось прочитать изображение.','error');};
    reader.onload=()=>{
      if(!current())return;
      const url=String(reader.result),test=new Image();
      test.onerror=()=>{if(current())setMessage('Не удалось открыть это изображение.','error');};
      test.onload=()=>{if(!current())return;item.image=url;item.imageName=file.name;sectionState.set(imageSectionKey,true);images.set(url,{img:test,ready:true,failed:false,promise:Promise.resolve(true)});setMessage('Изображение добавлено локально');save();render();};
      test.src=url;
    };
    reader.readAsDataURL(file);
  }
  function pdfFromImages(pages) {
    const slideWidth=1280,slideHeight=720,pdfWidth=960,pdfHeight=540;
    const encoder=new TextEncoder(),chunks=[],offsets=[0];let length=0;
    if(!Array.isArray(pages) || !pages.length)throw new Error('В презентации нет страниц');

    function pdfHexBytes(value) {
      return Array.from(value,byte=>byte.toString(16).padStart(2,'0')).join('').toUpperCase();
    }
    function pdfText(value) {
      // PDF text strings in UTF-16BE with a BOM. Replace unpaired surrogates so
      // an invalid JavaScript string cannot corrupt the annotation's label.
      const text=String(value),units=[];
      for(let i=0;i<text.length;i++) {
        const code=text.charCodeAt(i);
        if(code>=0xD800 && code<=0xDBFF) {
          const low=text.charCodeAt(i+1);
          if(low>=0xDC00 && low<=0xDFFF){units.push(code,low);i++;}else units.push(0xFFFD);
        } else if(code>=0xDC00 && code<=0xDFFF) units.push(0xFFFD);
        else units.push(code);
      }
      return 'FEFF'+units.map(unit=>unit.toString(16).padStart(4,'0')).join('').toUpperCase();
    }
    function safeUrl(value) {return linkVisuals.safeUrl(value);}
    function coordinate(value) {
      const rounded=Math.round(value*10000)/10000;
      return (Object.is(rounded,-0)?0:rounded).toFixed(4).replace(/\.?0+$/,'');
    }
    function linkInfo(link) {
      if(!link || typeof link!=='object')throw new Error('Некорректная ссылка');
      const {x,y,w,h}=link;
      if(![x,y,w,h].every(Number.isFinite) || w<=0 || h<=0)throw new Error('Некорректная область ссылки');
      const x1=Math.max(0,x),y1=Math.max(0,y),x2=Math.min(slideWidth,x+w),y2=Math.min(slideHeight,y+h);
      if(x2<=x1 || y2<=y1)throw new Error('Ссылка находится за пределами слайда');
      const sx=pdfWidth/slideWidth,sy=pdfHeight/slideHeight;
      const rect=[x1*sx,pdfHeight-y2*sy,x2*sx,pdfHeight-y1*sy].map(coordinate);
      const url=safeUrl(link.url),label=typeof link.label==='string' && link.label ? link.label : url;
      return {rect,url,label};
    }
    let nextAnnotation=3+pages.length*3;
    const prepared=pages.map(page=>{
      if(!page || !(page.bytes instanceof Uint8Array) || !page.bytes.length ||
         !Number.isSafeInteger(page.width) || page.width<=0 || !Number.isSafeInteger(page.height) || page.height<=0 ||
         (page.links!==undefined && !Array.isArray(page.links)))throw new Error('Некорректные данные страницы PDF');
      return {...page,links:(page.links || []).map(link=>({...linkInfo(link),number:nextAnnotation++}))};
    });
    const add=value=>{const bytes=typeof value==='string'?encoder.encode(value):value;chunks.push(bytes);length+=bytes.length;};
    const obj=(number,body)=>{offsets[number]=length;add(number+' 0 obj\n');add(body);add('\nendobj\n');};
    add('%PDF-1.4\n%FCRM\n');
    obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
    obj(2,'<< /Type /Pages /Kids ['+prepared.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] /Count '+prepared.length+' >>');
    prepared.forEach((page,i)=>{
      const number=3+i*3,image=number+1,content=number+2;
      const annots=page.links.length?' /Annots ['+page.links.map(link=>link.number+' 0 R').join(' ')+']':'';
      obj(number,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 960 540] /Resources << /XObject << /Im0 '+image+' 0 R >> >> /Contents '+content+' 0 R'+annots+' >>');
      offsets[image]=length;add(image+' 0 obj\n<< /Type /XObject /Subtype /Image /Width '+page.width+' /Height '+page.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+page.bytes.byteLength+' >>\nstream\n');add(page.bytes);add('\nendstream\nendobj\n');
      const stream='q\n960 0 0 540 0 0 cm\n/Im0 Do\nQ\n';obj(content,'<< /Length '+encoder.encode(stream).length+' >>\nstream\n'+stream+'endstream');
    });
    prepared.forEach((page,i)=>page.links.forEach(link=>{
      const number=3+i*3;
      obj(link.number,'<< /Type /Annot /Subtype /Link /P '+number+' 0 R /Rect ['+link.rect.join(' ')+'] /Border [0 0 0] /Contents <'+pdfText(link.label)+'> /A << /S /URI /URI <'+pdfHexBytes(encoder.encode(link.url))+'>'+' >> >>');
    }));
    const xref=length,count=nextAnnotation;add('xref\n0 '+count+'\n0000000000 65535 f \n');
    for(let i=1;i<count;i++) {
      if(!Number.isSafeInteger(offsets[i]) || offsets[i]>9999999999)throw new Error('Не удалось создать оглавление PDF');
      add(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
    }
    add('trailer\n<< /Size '+count+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF');
    return new Blob(chunks,{type:'application/pdf'});
  }
  let exportErrors=[];
  async function exportPdf() {
    try {
      if(deck.slides.some(slide=>coverPositionDrafts.has(coverPositionDraftKey(slide.id)))){setMessage('PDF не создан. Исправьте положение заголовка на отмеченном слайде.','error');redraw();return;}
      if(jiraSyncPromise)await jiraSyncPromise;else if(collectJiraTasks(deck,window.location.origin).enabled)await refreshJiraStatuses();
      const snapshot=JSON.parse(JSON.stringify(deck));await fontsReady;
      const urls=new Set();
      function collect(list){for(const item of list){if(item.image)urls.add(item.image);for(const table of item.tables || (item.table?[item.table]:[]))for(const row of table.rows || [])for(const cell of row.cellSettings || [])for(const link of cell?.links || [])if(link.jiraIcon==='issue'){const key=jiraIssueKey(link.url,window.location.origin),url=safeIssueIcon(link.jiraTypeIcon || '') || issueTypeIcon(key);if(url)urls.add(url);}for(const link of item.links || [])if(link.jiraIcon==='issue'){const key=jiraIssueKey(link.url,window.location.origin),url=safeIssueIcon(link.jiraTypeIcon || '') || issueTypeIcon(key);if(url)urls.add(url);}if(item.type==='group')collect(item.children || []);}}
      for(const slide of snapshot.slides){if(slide.document.coverAvatar)urls.add(slide.document.coverAvatar);for(const person of slide.document.coverExtraSpeakers || [])if(person.avatar)urls.add(person.avatar);slide.document.columns.forEach(collect);}
      await Promise.all([...issueTypeRequests.values()].map(entry=>entry.promise));for(const slide of snapshot.slides)slide.document.columns.forEach(collect);
      await Promise.all([...urls].map(async url=>{
        const entry=loadedImage(url);await entry?.promise;
        if(entry?.ready && entry.img.decode)try{await entry.img.decode();}catch(error){entry.failed=true;entry.ready=false;}
      }));
      exportErrors=[];
      for(let index=0;index<snapshot.slides.length;index++){
        const slide=snapshot.slides[index],check=draw(document.createElement('canvas'),slide.document);
        for(const error of check.problems)exportErrors.push({slideId:slide.id,index:index+1,title:slide.document.title || 'Без названия',...error});
      }
      if(exportErrors.length){setMessage('PDF не создан. Исправьте отмеченные слайды.','error');render();return;}
      setMessage('Подготавливаем PDF…');const pages=[];
      for(const slide of snapshot.slides) {
        const canvas=document.createElement('canvas'),result=draw(canvas,slide.document,{scale:2});
        const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('Не удалось создать изображение')),'image/jpeg',.96));
        pages.push({bytes:new Uint8Array(await blob.arrayBuffer()),width:canvas.width,height:canvas.height,links:result.links});
      }
      saveFile(pdfFromImages(pages),'FCRM-презентация.pdf');setMessage('PDF подготовлен и передан браузеру для скачивания.'+(jiraSyncLastProblem?' Статус Jira не получен для '+jiraSyncLastProblem+' элементов: использован введённый статус.':''),jiraSyncLastProblem?'error':'info');
    } catch(error) {setMessage('Не удалось создать PDF. Изменения остаются в редакторе; попробуйте ещё раз.','error');}
  }
  async function exportPowerPoint() {
    try {
      if(typeof pptxExporter!=='function')throw new Error('Экспорт PPTX недоступен в этой сборке.');
      if(deck.slides.some(slide=>coverPositionDrafts.has(coverPositionDraftKey(slide.id)))){setMessage('PPTX не создан. Исправьте положение заголовка на отмеченном слайде.','error');redraw();return;}
      if(jiraSyncPromise)await jiraSyncPromise;else if(collectJiraTasks(deck,window.location.origin).enabled)await refreshJiraStatuses();
      const snapshot=JSON.parse(JSON.stringify(deck));await fontsReady;const urls=new Set();
      function collect(list){for(const item of list){if(item.image)urls.add(item.image);for(const table of item.tables || (item.table?[item.table]:[]))for(const row of table.rows || [])for(const cell of row.cellSettings || [])for(const link of cell?.links || [])if(link.jiraIcon==='issue'){const key=jiraIssueKey(link.url,window.location.origin),url=safeIssueIcon(link.jiraTypeIcon || '') || issueTypeIcon(key);if(url)urls.add(url);}for(const link of item.links || [])if(link.jiraIcon==='issue'){const key=jiraIssueKey(link.url,window.location.origin),url=safeIssueIcon(link.jiraTypeIcon || '') || issueTypeIcon(key);if(url)urls.add(url);}if(item.type==='group')collect(item.children || []);}}
      for(const slide of snapshot.slides){if(slide.document.coverAvatar)urls.add(slide.document.coverAvatar);for(const person of slide.document.coverExtraSpeakers || [])if(person.avatar)urls.add(person.avatar);slide.document.columns.forEach(collect);}
      await Promise.all([...issueTypeRequests.values()].map(entry=>entry.promise));for(const slide of snapshot.slides)slide.document.columns.forEach(collect);
      await Promise.all([...urls].map(async url=>{const entry=loadedImage(url);await entry?.promise;if(entry?.ready && entry.img.decode)try{await entry.img.decode();}catch(error){entry.failed=true;entry.ready=false;}}));
      exportErrors=[];for(let index=0;index<snapshot.slides.length;index++){const slide=snapshot.slides[index],check=draw(document.createElement('canvas'),slide.document);for(const error of check.problems)exportErrors.push({slideId:slide.id,index:index+1,title:slide.document.title || 'Без названия',...error});}
      if(exportErrors.length){setMessage('PPTX не создан. Исправьте отмеченные слайды.','error');render();return;}
      setMessage('Подготавливаем PPTX…');const blob=await pptxExporter(snapshot.slides,draw);saveFile(blob,'FCRM-презентация.pptx');setMessage('PPTX подготовлен. Текст и фигуры доступны для редактирования; графики представлены фигурами, а статусы зафиксированы на момент выгрузки.'+(jiraSyncLastProblem?' Статус Jira не получен для '+jiraSyncLastProblem+' элементов: использован введённый статус.':''),jiraSyncLastProblem?'error':'info');
    } catch(error) {setMessage('Не удалось создать PPTX: '+(error?.message || 'неизвестная ошибка')+'. Изменения остались в редакторе.','error');}
  }
  function revealHorizontalFocus(target) {
    // Keep a partially visible target stationary while a pointer click completes.
    if(pointerFocusPending)return;
    const row=target?.closest?.('.se-toolbar-main,.se-element-actions,.se-inspector-width');
    if(!row || row===target || !container?.contains(target))return;
    // Scroll only the horizontal row, not the editor or the surrounding Jira page.
    // Leave room for the visible focus outline at both edges.
    const outer=row.getBoundingClientRect(),item=target.getBoundingClientRect();
    const left=outer.left+row.clientLeft,right=left+row.clientWidth,inset=4;
    if(item.left<left+inset)row.scrollLeft-=left+inset-item.left;
    else if(item.right>right-inset)row.scrollLeft+=item.right-(right-inset);
  }
  function onKeydown(event) {
    if(event.target.matches?.('[data-se-inspector-separator]')){
      const current=Math.min(inspectorWidth,inspectorMaximum()),values={ArrowLeft:current+16,ArrowRight:current-16,Home:280,End:inspectorMaximum()};
      if(Object.hasOwn(values,event.key)){event.preventDefault();setInspectorWidth(values[event.key]);return;}
    }
    if(!pendingConfirm && tableModal && event.key==='Escape'){event.preventDefault();tableModal=null;render();return;}
    if(!pendingConfirm && !slideManagerOpen && !addModalOpen && !layoutModalOpen && !tableModal)return;
    const modal=container.querySelector(pendingConfirm?'.se-modal:not(.se-slide-manager):not(.se-table-modal)':tableModal?'.se-table-modal':slideManagerOpen?'.se-slide-manager':addModalOpen?'.se-add-modal':'.se-layout-modal');
    if(!pendingConfirm && (addModalOpen || layoutModalOpen) && event.key==='Escape'){event.preventDefault();const wasAdd=addModalOpen;addModalOpen=false;layoutModalOpen=false;render();container.querySelector(wasAdd?'[data-se-action="open-add-modal"]':'[data-se-action="open-layout-modal"]')?.focus();return;}
    if(!pendingConfirm && slideManagerOpen && event.key==='Escape'){event.preventDefault();slideManagerOpen=false;render();container.querySelector('[data-se-action="open-slide-manager"]')?.focus();return;}
    if(event.key==='Escape'){event.preventDefault();pendingConfirm=null;render();return;}
    if(event.key==='Tab' && modal){
      const buttons=[...modal.querySelectorAll('button:not(:disabled),select:not(:disabled),textarea:not(:disabled),input:not(:disabled):not([hidden]):not([type=hidden]),[tabindex]:not([tabindex="-1"])')];
      if(buttons.length && (!modal.contains(document.activeElement) || (event.shiftKey && document.activeElement===buttons[0]) || (!event.shiftKey && document.activeElement===buttons[buttons.length-1]))){event.preventDefault();(event.shiftKey?buttons[buttons.length-1]:buttons[0]).focus();}
    }
  }
  function planSprintPresentation(name,groups) {
      const slides=[], canvas=document.createElement('canvas');let current=null,column=3;
      function advance(){column++;if(!current || column>=3){const documentValue=newDoc();documentValue.title=name;documentValue.layout='3';documentValue.columns=[[],[],[]];documentValue.columnAlignments=['bottom','bottom','bottom'];current={id:uid(),document:documentValue};slides.push(current);column=0;}}
      for(const stream of groups){
        for(const theme of stream.themes){
          if(!current)advance();let block=null,pieceTasks=0,previousEpic=null,island=null;
          function startBlock(){block=createItem('group');block.title=theme.name;block.body='';block.innerColumns=1;block.children=[];block.badges=[{...badge(),id:uid(),enabled:true,text:stream.name,color:'#34373c',colorMode:'explicit',position:'bottom'}];current.document.columns[column].push(block);pieceTasks=0;previousEpic=null;island=null;}
          startBlock();
          for(const epic of theme.epics)for(const task of epic.tasks){
            for(;;){
              const fresh=previousEpic!==epic;
              if(fresh){island=createItem('island');island.title=epic.name || '';island.body=epic.description || '';island.linksLayout='vertical';island.linksGroup='grouped';block.children.push(island);}
              island.links.push({id:uid(),type:'jira',label:task.title+(task.description?'\n'+task.description:''),url:window.location.origin+'/browse/'+encodeURIComponent(task.key),variant:'compact',appearance:'neutral',jiraIconOnly:true,jiraIcon:'issue',jiraTypeIcon:safeIssueIcon(task.issueTypeIcon || ''),status:task.status || '',statusVisible:true,jiraSync:true,statusPlacement:'right',statusColorMode:'inherit',labelWeight:400,statusWeight:400});
              const problems=draw(canvas,current.document).problems;
              const specific=problems.find(problem=>problem.id==='title' || (problem.id===block.id && (problem.entityId || problem.label.startsWith('Заголовок'))) || (problem.id===island.id && (problem.label.startsWith('Заголовок') || (epic.description && problem.label.startsWith('Описание')))));
              if(specific){let field='task',key=task.key,message='Проверьте текст задачи '+task.key+'.';if(specific.id==='title'){field='sprint';key='';message='Название спринта не помещается в заголовок слайда. Сократите его на первом шаге.';}else if(specific.id===block.id && specific.entityId){field='component';key=stream.key || stream.name;message='Название компонента не помещается в бейдж. Сократите подпись на шаге «Задачи».';}else if(specific.id===block.id){field='theme';key=theme.key || theme.name;message='Название тематики не помещается в две строки. Сократите его на шаге «Задачи».';}else{field='epic';key=epic.key || epic.name;message=specific.label.startsWith('Описание')?'Описание эпика не помещается по ширине. Сократите длинное слово на шаге «Эпики».':'Название эпика не помещается в две строки. Сократите его на шаге «Эпики».';}throw Object.assign(new Error(message),{field,key});}
              const overflow=problems.some(problem=>problem.label.includes('не помещается на слайде'));
              const other=problems.find(problem=>problem.id===island.id && problem.label.includes('не помещается') && !problem.label.includes('на слайде'));if(other)throw Object.assign(new Error('Текст задачи '+task.key+' не помещается по ширине. Сократите непрерывное слово или ссылку.'),{field:'task',key:task.key});
              if(!overflow){pieceTasks++;previousEpic=epic;break;}
              island.links.pop();if(fresh)block.children.pop();
              if(!pieceTasks){current.document.columns[column].pop();if(!current.document.columns[column].length)throw Object.assign(new Error(epic.description ? 'Название или описание эпика вместе с задачей '+task.key+' не помещаются. Сократите описание эпика или текст задачи.' : 'Название или описание задачи '+task.key+' не помещается в колонке. Сократите текст задачи.'),{field:epic.description?'epic':'task',key:epic.description?(epic.key || epic.name):task.key});}
              advance();startBlock();
            }
          }
        }
      }
      if(!slides.length)throw new Error('Выберите хотя бы одну задачу.');return slides;
  }
  return {
    async validateSprintPresentation(name,groups) {await fontsReady;try{planSprintPresentation(name,groups);return null;}catch(error){return {message:error.message,field:error.field || 'general',key:error.key || ''};}},
    async createSprintPresentation(name, groups) {
      if(shared)throw new Error('Сначала вернитесь к локальным презентациям во вкладке «Слайды».');
      if(initializationPending) await initializationPending;
      await fontsReady;
      if(!ready || conflict || corrupt || recoveryDecisionPending() || legacyCheckBlocked || source236Blocked || source237Blocked || !db || saveFailed) throw new Error('Сначала завершите восстановление или сохранение презентаций во вкладке «Слайды».');
      const slides=planSprintPresentation(name,groups);
      syncPresentation();const id=uid(),nextDeck={schema:3,activeId:slides[0].id,slides};
      presentations.push({id,name,deck:nextDeck});activePresentationId=id;deck=nextDeck;doc=slides[0].document;selected=null;activeTableRow=null;save();render();void refreshJiraStatuses();
    },
    mount(host) {
      container=host;
      if(!mounted.has(host)){
        mounted.add(host);host.addEventListener('dragstart',onDragStart);host.addEventListener('dragover',onDragOver);host.addEventListener('drop',onDrop);host.addEventListener('dragend',onDragEnd);host.addEventListener('click',onClick);host.addEventListener('input',onInput);host.addEventListener('change',onChange);host.addEventListener('keydown',onKeydown);host.addEventListener('pointerdown',onInspectorPointerDown);host.addEventListener('focusout',event=>{if(event.target.dataset?.seEntityField==='url')requestAnimationFrame(redraw);});
        host.addEventListener('focusin',event=>{const target=event.target;if(tableModal && target.dataset.seModalCell!==undefined){const source=Number(target.dataset.seModalCell),rowId=target.dataset.seModalRow;if(tableModal.source!==source || tableModal.rowId!==rowId){tableModal.source=source;tableModal.rowId=rowId;const template=document.createElement('div');template.innerHTML=tableModalMarkup();const oldPanel=container.querySelector('.se-table-modal-cell'),nextPanel=template.querySelector('.se-table-modal-cell');if(oldPanel && nextPanel)oldPanel.replaceWith(nextPanel);container.querySelectorAll('.se-table-modal-grid td.is-active').forEach(cell=>cell.classList.remove('is-active'));target.closest('td')?.classList.add('is-active');return;}}revealHorizontalFocus(target);});
        host.addEventListener('toggle',event=>{
          if(!event.target.isConnected)return;
          if(event.target.matches?.('[data-se-cell-link-detail]') && tableModal){const id=event.target.dataset.seCellLinkDetail;if(event.target.open)tableModal.linkId=id;else if(tableModal.linkId===id)tableModal.linkId=null;}
          if(event.target.matches?.('[data-se-table-row]') && event.target.open)activeTableRow=event.target.dataset.seTableRow;
          if(event.target.matches?.('[data-se-badge-item]') && event.target.open)activeBadgeId=event.target.dataset.seBadgeItem;
          if(event.target.matches?.('[data-se-entity]') && event.target.open){const id=event.target.dataset.seEntity,owner=find(selected)?.item;activeEntityId=id;selectedEntityId=id;selectedEntityKind=['links','tasks','activities','events'].find(kind=>entityList(owner || {},kind).some(value=>value.id===id)) || null;redraw();}
          if(event.target.matches?.('[data-se-table]'))sectionState.set(event.target.dataset.seTableKey,event.target.open);
          if(event.target.matches?.('[data-se-details]'))sectionState.set(event.target.dataset.seSectionKey,event.target.open);
        },true);
      }
      if(!viewportBound){viewportBound=true;window.addEventListener('resize',()=>{applyInspectorWidth();scheduleFit();});window.addEventListener('pointermove',onInspectorPointerMove);window.addEventListener('pointerup',onInspectorPointerUp);window.addEventListener('pointercancel',onInspectorPointerUp);document.addEventListener('scroll',scheduleFit,true);window.addEventListener('focus',()=>{checkSource236();checkSource237();checkLegacyFresh();});window.addEventListener('storage',event=>{if(event.key===STORAGE_KEY)checkLegacyFresh();});document.addEventListener('visibilitychange',()=>{if(!document.hidden){checkSource236();checkSource237();checkLegacyFresh();}});setInterval(()=>{if(!shared){checkSource236();checkSource237();}else if(!sharedBusy && !sharedError){if(sharedClient.selected)sharedClient.renew().catch(error=>{sharedError='Не удалось подтвердить блокировку: '+error.message+'. Скачайте локальную копию.';render();});else sharedRefresh().then(()=>{if(!slideManagerOpen && !tableModal && !pendingConfirm)render();}).catch(error=>{shared.status='Нет связи с сервером';updateStatus();});}},15000);installFonts();}
      render();if(!ready && !initializationPending)initializationPending=initialize().finally(()=>{initializationPending=null;});
    },
    getState(){return doc;},
    getDeck(){return deck;}
  };
}
