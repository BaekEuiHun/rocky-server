const STEPS = [
    { id: "precheck", label: "1) 사전 점검", desc: "OS/커널/디스크/메모리/SELinux/방화벽 상태 확인" },
    { id: "set_hostname_timezone", label: "2) 호스트네임/타임존",
        desc: "hostname 및 타임존(예: Asia/Seoul) 설정",
        needs: [{ key: "hostname", label: "Hostname", placeholder: "ex) web01" },
            { key: "timezone", label: "Timezone", placeholder: "ex) Asia/Seoul" }] },
    { id: "network_config", label: "3) 네트워크 설정 확인/적용",
        desc: "IP/게이트웨이/방화벽 기본 규칙 확인 및 적용" },
    { id: "firewall_selinux", label: "4) 방화벽 & SELinux",
        desc: "HTTP/HTTPS 오픈, httpd_can_network_connect 등 필요 정책 적용" },
    { id: "install-packages", label: "5) 필수 패키지 설치",
        desc: "dnf update, nginx/git/unzip/tar 등 설치" },
    { id: "upload_and_install", label: "6) 설치파일 업로드",
        desc: "로컬 파일 업로드 후 원격 /opt/app 에서 압축해제",
        mode: "upload", needs: [{ key: "artifact_name", label: "업로드 파일명", placeholder: "ex) install.tar" }] },
    { id: "install_script", label: "7) 설치 스크립트 실행", desc: "원격 경로에서 install.sh 실행(있을 경우)" },
    { id: "nginx_setup", label: "8) NGINX 설정 반영",
        desc: "server_name 반영 → nginx -t → 서비스 재시작",
        needs: [{ key: "server_name", label: "server_name", placeholder: "ex) 192.168.11.11:40000" }] },
    { id: "service_setup", label: "9) 서비스 등록 & 기동", desc: "systemd enable/start/status 확인" },
    { id: "rollback_cleanup", label: "10) 롤백/정리", desc: "문제 시 생성 파일/설정 원복 및 정리" }
];

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const elSteps = $("#steps"), elLog = $("#log"), elToast = $("#toast"),
    elTarget = $("#targetId"), elPing = $("#btn-ping"), elClearLog = $("#clear-log");
let busy = false;

function toast(msg, ms = 2000){ elToast.textContent = msg; elToast.classList.add("show"); setTimeout(()=>elToast.classList.remove("show"), ms); }
function appendResultCard(r){
    const card = document.createElement("div"); card.className="card-result";
    const title = document.createElement("div"); title.innerHTML = `<strong>${r.title||""}</strong>`;
    const meta = document.createElement("div"); meta.className="meta";
    const badge = document.createElement("span"); badge.className=`badge ${r.ok?"ok":"fail"}`; badge.textContent=r.ok?"OK":"FAIL";
    const exit = document.createElement("span"); exit.textContent=`exit=${r.exitCode}`;
    const took = document.createElement("span"); took.textContent=`${(r.tookMs||0)} ms`;
    meta.append(badge,exit,took);
    const stdout = document.createElement("div"); stdout.className="stdout"; stdout.textContent=r.stdout||"";
    card.append(title,meta,stdout);
    if(r.stderr){ const se=document.createElement("div"); se.className="stderr"; se.textContent=r.stderr; card.append(se); }
    elLog.append(card); elLog.scrollTop=elLog.scrollHeight;
}
function renderResults(data){ (Array.isArray(data)?data:[data]).forEach(appendResultCard); }
function disableAll(disabled){ busy=disabled; $$(".btn").forEach(b=>b.disabled=disabled); }

async function apiRun(target, playbook, params){
    const res = await fetch(`/api/run?target=${encodeURIComponent(target)}&playbook=${encodeURIComponent(playbook)}`, {
        method:"POST", headers:{ "Content-Type":"application/json" }, body: JSON.stringify(params||{})
    });
    if(!res.ok) throw new Error(`HTTP ${res.status}`); return res.json();
}
async function apiUploadAndRun(target, playbook, file, params){
    const form = new FormData(); form.append("file", file); form.append("params", JSON.stringify(params||{}));
    const res = await fetch(`/api/upload-and-run?target=${encodeURIComponent(target)}&playbook=${encodeURIComponent(playbook)}`, { method:"POST", body: form });
    if(!res.ok) throw new Error(`HTTP ${res.status}`); return res.json();
}

function makeInput(key,label,ph=""){ const wrap=document.createElement("div"); wrap.className="row";
    wrap.innerHTML=`<label class="lbl" for="${key}">${label}</label><input class="input" id="${key}" name="${key}" placeholder="${ph}" />`; return wrap; }

function renderSteps(){
    STEPS.forEach(step=>{
        const card=document.createElement("section"); card.className="step";
        const h=document.createElement("h3"); h.textContent=step.label; card.append(h);
        if(step.desc){ const d=document.createElement("div"); d.className="desc"; d.textContent=step.desc; card.append(d); }
        const inputs=document.createElement("div"); inputs.className="inputs";
        const paramElems={};
        if(Array.isArray(step.needs)){ step.needs.forEach(n=>{ const row=makeInput(`${step.id}__${n.key}`, n.label, n.placeholder||""); const input=row.querySelector("input"); paramElems[n.key]=input; inputs.append(row); }); }
        if(step.mode==="upload"){ const up=document.createElement("div"); up.className="uploader"; up.innerHTML=`<input type="file" id="${step.id}__file" class="input file" accept=".tar,.tgz,.tar.gz" />`; inputs.append(up); }
        if(inputs.children.length) card.append(inputs);
        const btn=document.createElement("button"); btn.className="btn"; btn.textContent="실행";
        btn.addEventListener("click", async()=>{
            const target=elTarget.value.trim(); if(!target) return toast("타깃 ID를 입력하세요 (targets.yml의 id)");
            try{
                disableAll(true);
                const params={}; Object.keys(paramElems).forEach(k=>{ const v=paramElems[k].value.trim(); if(v) params[k]=v; });
                if(step.mode==="upload"){
                    const fileEl=$(`#${step.id}__file`); if(!fileEl||!fileEl.files||fileEl.files.length===0){ toast("업로드할 파일을 선택하세요"); return; }
                    if(paramElems["artifact_name"] && !params["artifact_name"]) params["artifact_name"]=fileEl.files[0].name;
                    const data=await apiUploadAndRun(target, step.id, fileEl.files[0], params); renderResults(data); toast(`${step.label} 완료`);
                }else{
                    const data=await apiRun(target, step.id, params); renderResults(data); toast(`${step.label} 완료`);
                }
            }catch(e){ toast(`실패: ${e.message}`); } finally{ disableAll(false); }
        });
        card.append(btn); elSteps.append(card);
    });
}

$("#btn-ping").addEventListener("click", async()=>{
    const target=elTarget.value.trim(); if(!target) return toast("타깃 ID를 입력하세요");
    try{ disableAll(true); const data=await apiRun(target,"precheck",{}); renderResults(data); toast("핑(사전 점검) 완료"); }
    catch(e){ toast(`실패: ${e.message}`); }
    finally{ disableAll(false); }
});
$("#clear-log").addEventListener("click",()=>{ elLog.innerHTML=""; });
renderSteps();
