(function(){
  const { createClient } = window.supabase;
  const supabase = createClient(window.APP_CONFIG.SUPABASE_URL, window.APP_CONFIG.SUPABASE_PUBLISHABLE_KEY, {
    auth:{ persistSession:true, autoRefreshToken:true }
  });
  const app = document.getElementById("app");
  const state = { lang: localStorage.getItem("zan_lang") || "ar", session:null, me:null, role:null };

  const I18N = window.I18N || {};
  const t = (k) => (I18N[state.lang] && I18N[state.lang][k]) || k;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const nowIso = () => new Date().toISOString();
  const today = () => new Date().toISOString().slice(0,10);
  const normPhone = (v) => {
    let p = String(v || "").replace(/\D/g, "");
    if (p.startsWith("05")) p = "966" + p.slice(1);
    if (p.startsWith("5") && p.length === 9) p = "966" + p;
    return p;
  };
  const canEditWarranty = (w) => !!w && !w.edit_used && (Date.now() - new Date(w.created_at).getTime() <= 86400000);
  const msg = (m,ok=true)=> m?`<div class="msg ${ok?"ok":"bad"}">${esc(m)}</div>`:"";
  const route = () => location.hash.replace(/^#/, "") || "/";

  function setDir(){
    document.documentElement.lang = state.lang;
    document.documentElement.dir = state.lang === "en" ? "ltr" : "rtl";
    document.body.classList.toggle("ltr", state.lang === "en");
  }
  function topbar(){
    return `<div class="topbar">
      <div class="brand">
        <img src="assets/xpel-black.png" class="logo-xpel" alt="XPEL">
        <img src="assets/zan-black.png" class="logo-zan" alt="ZAN">
      </div>
      <button class="btn btn-ghost" id="toggle-lang">${state.lang==="ar"?"EN":"AR"}</button>
    </div>`;
  }
  function publicWrap(inner){
    return `<div class="shell">${topbar()}<div class="wrap">${inner}</div></div>`;
  }
  function sidebar(role, active){
    const items = role==="dealer"
      ? [["dashboard","#/dealer-dashboard",t("dashboard")],["new","#/dealer-new-warranty",t("newWarranty")],["mine","#/dealer-warranties",t("myWarranties")],["verify","#/verify",t("verifyWarranty")]]
      : [["dashboard","#/admin-dashboard",t("dashboard")],["dealers","#/admin-dealers",t("dealers")],["rolls","#/admin-rolls",t("rolls")],["warranties","#/admin-warranties",t("warranties")],["reports","#/admin-reports",t("reports")],["import","#/admin-import",t("importData")],["settings","#/admin-settings",t("settings")]];
    return `<aside class="sidebar">
      <div class="brand brand-mini">
        <img src="assets/xpel-white.png" class="logo-xpel" alt="XPEL">
        <img src="assets/zan-white.png" class="logo-zan" alt="ZAN">
      </div>
      <div class="side-links">
        ${items.map(([k,h,l])=>`<a class="side-link ${active===k?"active":""}" href="${h}">${l}</a>`).join("")}
        <a class="side-link" href="#/logout">${t("logout")}</a>
      </div>
    </aside>`;
  }
  function previewInput(input){
    const file = input.files && input.files[0];
    const preview = input.parentElement.querySelector(".preview");
    if (!file || !preview) return;
    const r = new FileReader();
    r.onload = () => preview.innerHTML = file.type.startsWith("image/") ? `<img src="${r.result}">` : `<span class="muted">${esc(file.name)}</span>`;
    r.readAsDataURL(file);
  }
  async function loadMe(){
    const { data:{session} } = await supabase.auth.getSession();
    state.session = session; state.me = null; state.role = null;
    if (!session) return;
    let { data:admin } = await supabase.from("admins").select("*").eq("id", session.user.id).maybeSingle();
    if (admin){ state.me = admin; state.role = "admin"; return; }
    let { data:dealer } = await supabase.from("dealers").select("*").eq("id", session.user.id).maybeSingle();
    if (dealer){ state.me = dealer; state.role = "dealer"; return; }
  }
  async function upload(bucket, path, file){
    const { error } = await supabase.storage.from(bucket).upload(path, file, { upsert:true });
    if (error) throw error;
    return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
  }
  async function dealerRegister(fd){
    const dealer_name = String(fd.get("dealer_name")||"").trim();
    const email = String(fd.get("email")||"").trim().toLowerCase();
    const phone = normPhone(fd.get("phone")||"");
    const password = String(fd.get("password")||"");
    const password2 = String(fd.get("password2")||"");
    const city = String(fd.get("city")||"").trim();
    if (!dealer_name || !email || !phone || !password) return renderDealerRegister(t("requiredFields"), false);
    if (password !== password2) return renderDealerRegister(t("passwordMismatch"), false);
    const { error } = await supabase.auth.signUp({ email, password, options:{ data:{ dealer_name, phone, city } } });
    if (error) return renderDealerRegister(error.message, false);
    renderDealerRegister(t("pendingApproval"), true);
  }
  async function dealerLogin(fd){
    const email = String(fd.get("email")||"").trim().toLowerCase();
    const phone = normPhone(fd.get("phone")||"");
    const password = String(fd.get("password")||"");
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return renderDealerLogin(t("loginFailed"), false);
    await loadMe();
    if (state.role !== "dealer") return renderDealerLogin(t("loginFailed"), false);
    if (normPhone(state.me.phone || "") !== phone){ await supabase.auth.signOut(); return renderDealerLogin(t("phoneMismatch"), false); }
    if (state.me.status !== "active") return renderDealerLogin(t("accountInactive"), false);
    location.hash = "#/dealer-dashboard"; render();
  }
  async function adminLogin(fd){
    const email = String(fd.get("email")||"").trim().toLowerCase();
    const password = String(fd.get("password")||"");
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return renderAdminLogin(t("loginFailed"), false);
    await loadMe();
    if (state.role !== "admin") return renderAdminLogin(t("loginFailed"), false);
    location.hash = "#/admin-dashboard"; render();
  }
  async function adminSignupFromForm(){
    const form = document.getElementById("admin-login-form");
    const fd = new FormData(form);
    const email = String(fd.get("email")||"").trim().toLowerCase();
    const password = String(fd.get("password")||"");
    if (!email || !password) return renderAdminLogin(t("requiredFields"), false);
    const { error } = await supabase.auth.signUp({ email, password });
    if (error) return renderAdminLogin(error.message, false);
    renderAdminLogin(t("adminReady"), true);
  }
  async function verifySearch(fd){
    const q = String(fd.get("q")||"").trim();
    let { data:result } = await supabase.from("warranties").select("roll_number,dealer_name,product_category,install_date,city,status").eq("roll_number", q).maybeSingle();
    if (!result){
      let { data:used } = await supabase.from("used_rolls").select("roll_number,dealer_name,city,product_category,install_date,status").eq("roll_number", q).maybeSingle();
      result = used || null;
    }
    renderVerify(result, result ? "" : t("noResults"));
  }
  async function updateDealerStatus(id, status){
    const { error } = await supabase.from("dealers").update({ status }).eq("id", id);
    if (error) return alert(error.message);
    renderAdminDealers(status === "active" ? t("dealerActivated") : t("dealerDeactivated"));
  }
  async function addRolls(fd){
    const dealer_id = String(fd.get("dealer_id")||"");
    const product_category = String(fd.get("product_category")||"");
    const single = String(fd.get("roll_number")||"").trim();
    const bulk = String(fd.get("bulk_rolls")||"").trim();
    let nums = [];
    if (single) nums.push(single);
    if (bulk) nums = nums.concat(bulk.split(/[\n,;]+/).map(x => x.trim()).filter(Boolean));
    if (!dealer_id || !product_category || !nums.length) return renderAdminRolls(t("requiredFields"));
    const { data:dealer } = await supabase.from("dealers").select("id,dealer_name,email").eq("id", dealer_id).single();
    const rows = nums.map(n => ({ roll_number:n, product_category, dealer_id, dealer_name:dealer.dealer_name, dealer_email:dealer.email, status:"available", assigned_at:nowIso() }));
    const { error } = await supabase.from("rolls").insert(rows);
    if (error) return renderAdminRolls(error.message);
    renderAdminRolls(t("rollsAdded"));
  }
  async function importHistorical(fd){
    const csv = String(fd.get("csv_text")||"").trim();
    if (!csv) return renderAdminImport(t("requiredFields"));
    const lines = csv.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    const rows = lines.map(line => {
      const [roll_number,dealer_name,city,product_category,install_date,notes] = line.split(",").map(x => (x || "").trim());
      return { roll_number, dealer_name, city, product_category, install_date, notes, status:"used", source:"historical_import" };
    }).filter(r => r.roll_number);
    const { error } = await supabase.from("used_rolls").insert(rows);
    if (error) return renderAdminImport(error.message);
    renderAdminImport(t("importOk"));
  }
  async function saveWarranty(form){
    const fd = new FormData(form);
    const required = ["invoice_number","install_date","customer_name","customer_phone","plate_number","car_type","product_category","roll_number","city"];
    for (const k of required) if (!String(fd.get(k)||"").trim()) return renderDealerWarrantyNew(t("requiredFields"), false);
    const front = form.querySelector("input[name='front']").files[0];
    const rear = form.querySelector("input[name='rear']").files[0];
    const left = form.querySelector("input[name='left']").files[0];
    const right = form.querySelector("input[name='right']").files[0];
    if (!front || !rear || !left || !right) return renderDealerWarrantyNew(t("imageRequired"), false);
    const invoice_number = String(fd.get("invoice_number")).trim();
    const roll_number = String(fd.get("roll_number")).trim();
    const { data:existing } = await supabase.from("warranties").select("id").eq("invoice_number", invoice_number).maybeSingle();
    if (existing) return renderDealerWarrantyNew(t("invoiceExists"), false);
    const { data:roll } = await supabase.from("rolls").select("*").eq("roll_number", roll_number).maybeSingle();
    if (!roll || roll.dealer_id !== state.me.id) return renderDealerWarrantyNew(t("rollNotAssigned"), false);
    if (roll.status !== "available") return renderDealerWarrantyNew(t("rollUnavailable"), false);
    try{
      const folder = `${state.session.user.id}/${Date.now()}`;
      const invoiceFile = form.querySelector("input[name='invoice_file']").files[0] || null;
      const frontUrl = await upload("warranty-images", `${folder}/front_${front.name}`, front);
      const rearUrl = await upload("warranty-images", `${folder}/rear_${rear.name}`, rear);
      const leftUrl = await upload("warranty-images", `${folder}/left_${left.name}`, left);
      const rightUrl = await upload("warranty-images", `${folder}/right_${right.name}`, right);
      let invoiceUrl = "", invoiceName = "";
      if (invoiceFile){
        invoiceName = invoiceFile.name;
        invoiceUrl = await upload("invoice-files", `${folder}/invoice_${invoiceFile.name}`, invoiceFile);
      }
      const payload = {
        dealer_id: state.me.id,
        dealer_name: state.me.dealer_name,
        dealer_email: state.me.email,
        dealer_phone: state.me.phone,
        invoice_number,
        install_date: String(fd.get("install_date")),
        customer_name: String(fd.get("customer_name")).trim(),
        customer_phone: normPhone(fd.get("customer_phone")),
        customer_email: String(fd.get("customer_email")||"").trim(),
        plate_number: String(fd.get("plate_number")).trim(),
        car_type: String(fd.get("car_type")).trim(),
        product_category: String(fd.get("product_category")).trim(),
        roll_number,
        installer_name: state.me.dealer_name,
        city: String(fd.get("city")).trim(),
        invoice_file_name: invoiceName,
        invoice_file_path: invoiceUrl,
        car_front_image: frontUrl,
        car_rear_image: rearUrl,
        car_side_left_image: leftUrl,
        car_side_right_image: rightUrl,
        created_at: nowIso(),
        edit_used: false,
        status: "submitted"
      };
      const { error } = await supabase.from("warranties").insert([payload]);
      if (error) return renderDealerWarrantyNew(error.message, false);
      await supabase.from("rolls").update({ status:"used", used_at:nowIso(), invoice_number, plate_number:payload.plate_number, car_type:payload.car_type }).eq("roll_number", roll_number);
      await supabase.from("used_rolls").insert([{ roll_number, dealer_name:payload.dealer_name, city:payload.city, product_category:payload.product_category, install_date:payload.install_date, source:"live_submission", status:"used", notes:"" }]);
      renderDealerWarrantyNew(t("warrantySaved"), true);
    }catch(err){
      renderDealerWarrantyNew(err.message || "Upload failed", false);
    }
  }
  async function updateWarranty(form){
    const id = form.dataset.id;
    const { data:w } = await supabase.from("warranties").select("*").eq("id", id).single();
    if (!canEditWarranty(w)) return renderDealerWarrantyEdit(id, t("onlyOnce24"), false);
    const fd = new FormData(form);
    const newRoll = String(fd.get("roll_number")||"").trim();
    if (newRoll !== w.roll_number){
      const { data:target } = await supabase.from("rolls").select("*").eq("roll_number", newRoll).maybeSingle();
      if (!target || target.dealer_id !== state.me.id) return renderDealerWarrantyEdit(id, t("rollNotAssigned"), false);
      if (target.status !== "available") return renderDealerWarrantyEdit(id, t("rollUnavailable"), false);
      await supabase.from("rolls").update({ status:"available", used_at:null, invoice_number:null, plate_number:null, car_type:null }).eq("roll_number", w.roll_number);
      await supabase.from("rolls").update({ status:"used", used_at:nowIso(), invoice_number:w.invoice_number, plate_number:String(fd.get("plate_number")).trim(), car_type:String(fd.get("car_type")).trim() }).eq("roll_number", newRoll);
    }
    const payload = {
      install_date: String(fd.get("install_date")),
      customer_name: String(fd.get("customer_name")).trim(),
      customer_phone: normPhone(fd.get("customer_phone")),
      customer_email: String(fd.get("customer_email")||"").trim(),
      plate_number: String(fd.get("plate_number")).trim(),
      car_type: String(fd.get("car_type")).trim(),
      product_category: String(fd.get("product_category")).trim(),
      roll_number: newRoll,
      city: String(fd.get("city")).trim(),
      updated_at: nowIso(),
      edit_used: true,
      status: "edited"
    };
    const { error } = await supabase.from("warranties").update(payload).eq("id", id);
    if (error) return renderDealerWarrantyEdit(id, error.message, false);
    renderDealerWarrantyEdit(id, t("warrantyEdited"), true);
  }

  function renderDealerRegister(m="",ok=false){
    app.innerHTML = publicWrap(`
      <div class="card card-pad" style="max-width:780px;margin:auto">
        <h1 class="title">${t("registerDealer")}</h1>
        <form id="dealer-register-form">
          <div class="grid-2">
            <div class="full"><label>${t("dealerName")}</label><input name="dealer_name" required></div>
            <div><label>${t("email")}</label><input name="email" type="email" required></div>
            <div><label>${t("phone")}</label><input name="phone" required></div>
            <div><label>${t("password")}</label><input name="password" type="password" required></div>
            <div><label>${t("confirmPassword")}</label><input name="password2" type="password" required></div>
            <div class="full"><label>${t("city")}</label><input name="city"></div>
          </div>
          <div class="row" style="margin-top:14px">
            <button class="btn btn-primary">${t("register")}</button>
            <button type="button" class="btn btn-ghost" data-route="#/dealer-login">${t("loginDealer")}</button>
          </div>
          ${msg(m,ok)}
        </form>
      </div>`);
  }
  function renderDealerLogin(m="",ok=false){
    app.innerHTML = publicWrap(`
      <div class="card card-pad" style="max-width:780px;margin:auto">
        <h1 class="title">${t("loginDealer")}</h1>
        <form id="dealer-login-form">
          <div class="grid-2">
            <div><label>${t("email")}</label><input name="email" type="email" required></div>
            <div><label>${t("phone")}</label><input name="phone" required></div>
            <div class="full"><label>${t("password")}</label><input name="password" type="password" required></div>
          </div>
          <div class="row" style="margin-top:14px">
            <button class="btn btn-primary">${t("login")}</button>
            <button type="button" class="btn btn-ghost" data-route="#/dealer-register">${t("registerDealer")}</button>
          </div>
          ${msg(m,ok)}
        </form>
      </div>`);
  }
  function renderAdminLogin(m="",ok=false){
    app.innerHTML = publicWrap(`
      <div class="card card-pad" style="max-width:780px;margin:auto">
        <h1 class="title">${t("adminLogin")}</h1>
        <form id="admin-login-form">
          <div class="grid-2">
            <div><label>${t("email")}</label><input name="email" type="email" required></div>
            <div><label>${t("password")}</label><input name="password" type="password" required></div>
          </div>
          <div class="row" style="margin-top:14px">
            <button class="btn btn-primary">${t("login")}</button>
            <button type="button" class="btn btn-ghost" id="admin-signup-btn">${t("setupAdmin")}</button>
          </div>
          ${msg(m,ok)}
        </form>
      </div>`);
  }
  function renderVerify(result=null,m=""){
    app.innerHTML = publicWrap(`
      <div class="verify-box">
        <div class="card card-pad">
          <h1 class="title">${t("verifyWarranty")}</h1>
          <form id="verify-form">
            <div class="grid-2"><div class="full"><label>${t("searchBy")}</label><input name="q" required></div></div>
            <div class="row" style="margin-top:14px"><button class="btn btn-primary">${t("search")}</button></div>
            ${msg(m,!!result)}
          </form>
          ${result ? `<div class="card card-pad" style="margin-top:18px;background:#fcfcfc">
            <div class="grid-2">
              <div><strong>${t("rollNumber")}:</strong> ${esc(result.roll_number)}</div>
              <div><strong>${t("dealer")}:</strong> ${esc(result.dealer_name || "-")}</div>
              <div><strong>${t("productCategory")}:</strong> ${esc(result.product_category || "-")}</div>
              <div><strong>${t("installDate")}:</strong> ${esc(result.install_date || "-")}</div>
              <div><strong>${t("city")}:</strong> ${esc(result.city || "-")}</div>
              <div><strong>${t("status")}:</strong> ${esc(result.status || "-")}</div>
            </div>
          </div>` : ""}
        </div>
      </div>`);
  }
  async function renderDealerWarrantyNew(m="",ok=false){
    const { data:rolls } = await supabase.from("rolls").select("*").eq("dealer_id", state.me.id).eq("status", "available");
    renderWarrantyForm(null, rolls || [], m, ok);
  }
  async function renderDealerWarrantyEdit(id,m="",ok=false){
    const [{ data:item }, { data:rolls }] = await Promise.all([
      supabase.from("warranties").select("*").eq("id", id).single(),
      supabase.from("rolls").select("*").eq("dealer_id", state.me.id)
    ]);
    renderWarrantyForm(item, rolls || [], m, ok);
  }
  function renderWarrantyForm(item, rolls, m="", ok=false){
    const mode = item ? "edit" : "new";
    app.innerHTML = `<div class="sidebar-layout">
      ${sidebar("dealer", mode==="new"?"new":"mine")}
      <main class="main">
        <div class="headline"><h1 class="title">${mode==="new"?t("newWarranty"):t("edit")}</h1></div>
        <div class="card card-pad">
          <form id="${mode==="new"?"warranty-new-form":"warranty-edit-form"}" data-id="${esc(item?.id || "")}">
            <div class="grid-2">
              <div><label>${t("invoiceNumber")}</label><input name="invoice_number" ${mode==="edit"?"readonly":""} value="${esc(item?.invoice_number || "")}" required></div>
              <div><label>${t("installDate")}</label><input name="install_date" type="date" value="${esc(item?.install_date || today())}" required></div>
              <div><label>${t("customerName")}</label><input name="customer_name" value="${esc(item?.customer_name || "")}" required></div>
              <div><label>${t("customerPhone")}</label><input name="customer_phone" value="${esc(item?.customer_phone || "")}" required></div>
              <div><label>${t("customerEmail")}</label><input name="customer_email" type="email" value="${esc(item?.customer_email || "")}"></div>
              <div><label>${t("plateNumber")}</label><input name="plate_number" value="${esc(item?.plate_number || "")}" required></div>
              <div><label>${t("carType")}</label><input name="car_type" value="${esc(item?.car_type || "")}" required></div>
              <div><label>${t("city")}</label><input name="city" value="${esc(item?.city || "")}" required></div>
              <div><label>${t("productCategory")}</label><select name="product_category" required><option value="">-</option>${["protection","tint","care","otherProducts"].map(k=>`<option value="${esc(t(k))}" ${item?.product_category===t(k)?"selected":""}>${t(k)}</option>`).join("")}</select></div>
              <div><label>${t("rollNumber")}</label><select name="roll_number" required><option value="">-</option>${rolls.map(r=>`<option value="${esc(r.roll_number)}" ${item?.roll_number===r.roll_number?"selected":""}>${esc(r.roll_number)} — ${esc(r.product_category)}</option>`).join("")}</select></div>
              ${mode==="new" ? `
                <div><label>${t("frontImage")}</label><input type="file" name="front" accept="image/*" required><div class="preview"><span class="muted">${t("frontImage")}</span></div></div>
                <div><label>${t("rearImage")}</label><input type="file" name="rear" accept="image/*" required><div class="preview"><span class="muted">${t("rearImage")}</span></div></div>
                <div><label>${t("leftImage")}</label><input type="file" name="left" accept="image/*" required><div class="preview"><span class="muted">${t("leftImage")}</span></div></div>
                <div><label>${t("rightImage")}</label><input type="file" name="right" accept="image/*" required><div class="preview"><span class="muted">${t("rightImage")}</span></div></div>
                <div class="full"><label>${t("invoiceFile")}</label><input type="file" name="invoice_file" accept="image/*,.pdf"><div class="preview"><span class="muted">${t("invoiceFile")}</span></div></div>
              ` : `<div class="full"><div class="note">${t("onlyOnce24")}</div></div>`}
            </div>
            <div class="row" style="margin-top:14px">
              <button class="btn btn-primary">${mode==="new"?t("saveWarranty"):t("saveEdit")}</button>
              <a class="btn btn-ghost" href="#/dealer-warranties">${t("myWarranties")}</a>
            </div>
            ${msg(m,ok)}
          </form>
        </div>
      </main>
    </div>`;
  }
  async function renderAdminDealers(m=""){
    const { data } = await supabase.from("dealers").select("*").order("created_at", { ascending:false });
    app.innerHTML = `<div class="sidebar-layout">${sidebar("admin","dealers")}<main class="main"><div class="headline"><h1 class="title">${t("dealers")}</h1></div>${msg(m,true)}<div class="card card-pad table-wrap"><table><thead><tr><th>${t("dealerName")}</th><th>${t("email")}</th><th>${t("phone")}</th><th>${t("city")}</th><th>${t("status")}</th><th>Actions</th></tr></thead><tbody>${(data||[]).map(d=>`<tr><td>${esc(d.dealer_name)}</td><td>${esc(d.email)}</td><td>${esc(d.phone||"-")}</td><td>${esc(d.city||"-")}</td><td><span class="badge ${esc(d.status)}">${esc(d.status)}</span></td><td class="row"><button class="btn btn-ok" data-activate="${esc(d.id)}">${t("activate")}</button><button class="btn btn-danger" data-deactivate="${esc(d.id)}">${t("deactivate")}</button></td></tr>`).join("") || `<tr><td colspan="6" class="muted">${t("noResults")}</td></tr>`}</tbody></table></div></main></div>`;
  }
  async function renderAdminRolls(m=""){
    const [{ data:dealers }, { data:rolls }] = await Promise.all([
      supabase.from("dealers").select("*").eq("status","active"),
      supabase.from("rolls").select("*").order("assigned_at", { ascending:false })
    ]);
    app.innerHTML = `<div class="sidebar-layout">${sidebar("admin","rolls")}<main class="main"><div class="headline"><h1 class="title">${t("rolls")}</h1></div>${msg(m,true)}<div class="card card-pad"><form id="add-rolls-form"><div class="grid-2"><div><label>${t("dealer")}</label><select name="dealer_id" required><option value="">-</option>${(dealers||[]).map(d=>`<option value="${esc(d.id)}">${esc(d.dealer_name)}</option>`).join("")}</select></div><div><label>${t("productCategory")}</label><select name="product_category" required><option value="">-</option>${["protection","tint","care","otherProducts"].map(k=>`<option value="${esc(t(k))}">${t(k)}</option>`).join("")}</select></div><div><label>${t("rollNumber")}</label><input name="roll_number"></div><div class="full"><label>${t("bulkRolls")} (${t("onePerLine")})</label><textarea name="bulk_rolls"></textarea></div></div><div class="row" style="margin-top:14px"><button class="btn btn-primary">${t("addRolls")}</button></div></form></div><div class="card card-pad table-wrap" style="margin-top:18px"><table><thead><tr><th>${t("rollNumber")}</th><th>${t("dealer")}</th><th>${t("productCategory")}</th><th>${t("status")}</th></tr></thead><tbody>${(rolls||[]).map(r=>`<tr><td>${esc(r.roll_number)}</td><td>${esc(r.dealer_name||"-")}</td><td>${esc(r.product_category)}</td><td><span class="badge ${esc(r.status)}">${esc(r.status)}</span></td></tr>`).join("") || `<tr><td colspan="4" class="muted">${t("noResults")}</td></tr>`}</tbody></table></div></main></div>`;
  }
  async function openWarranty(id){
    const { data:w } = await supabase.from("warranties").select("*").eq("id", id).single();
    const root = document.getElementById("modal-root");
    if (root) root.innerHTML = `<div class="modal"><div class="modal-box"><button class="close-x" data-close-modal>${t("close")}</button><h2>${esc(w.id)}</h2><div class="grid-2"><div><strong>${t("invoiceNumber")}:</strong> ${esc(w.invoice_number)}</div><div><strong>${t("dealer")}:</strong> ${esc(w.dealer_name)}</div><div><strong>${t("rollNumber")}:</strong> ${esc(w.roll_number)}</div><div><strong>${t("plateNumber")}:</strong> ${esc(w.plate_number)}</div></div><div class="image-grid" style="margin-top:16px"><div class="preview">${w.car_front_image?`<img src="${w.car_front_image}">`:""}</div><div class="preview">${w.car_rear_image?`<img src="${w.car_rear_image}">`:""}</div><div class="preview">${w.car_side_left_image?`<img src="${w.car_side_left_image}">`:""}</div><div class="preview">${w.car_side_right_image?`<img src="${w.car_side_right_image}">`:""}</div></div><div class="row" style="margin-top:16px">${w.invoice_file_path?`<button class="btn btn-primary" data-open-invoice="${esc(w.id)}">${t("openInvoice")}</button>`:""}<button class="btn btn-ghost" data-print-warranty="${esc(w.id)}">${t("downloadPdf")}</button></div></div></div>`;
  }
  async function openInvoice(id){
    const { data:w } = await supabase.from("warranties").select("invoice_file_path").eq("id", id).single();
    if (w && w.invoice_file_path) window.open(w.invoice_file_path, "_blank");
  }
  async function printWarranty(id){
    const { data:w } = await supabase.from("warranties").select("*").eq("id", id).single();
    printHTML("Warranty", `<h1>${esc(w.id)}</h1><table><tr><th>${t("invoiceNumber")}</th><td>${esc(w.invoice_number)}</td></tr><tr><th>${t("dealer")}</th><td>${esc(w.dealer_name)}</td></tr><tr><th>${t("rollNumber")}</th><td>${esc(w.roll_number)}</td></tr><tr><th>${t("plateNumber")}</th><td>${esc(w.plate_number)}</td></tr><tr><th>${t("installDate")}</th><td>${esc(w.install_date)}</td></tr></table><div>${w.car_front_image?`<img src="${w.car_front_image}">`:""}${w.car_rear_image?`<img src="${w.car_rear_image}">`:""}${w.car_side_left_image?`<img src="${w.car_side_left_image}">`:""}${w.car_side_right_image?`<img src="${w.car_side_right_image}">`:""}</div>`);
  }
  async function exportTable(kind){
    const map = { dealers:"dealers", rolls:"rolls", warranties:"warranties", used_rolls:"used_rolls" };
    const { data } = await supabase.from(map[kind]).select("*");
    csvFromRows(`${kind}.csv`, data || []);
  }
  async function printTable(kind){
    const map = { dealers:"dealers", rolls:"rolls", warranties:"warranties", used_rolls:"used_rolls" };
    const { data } = await supabase.from(map[kind]).select("*");
    const rows = data || [], headers = rows.length ? Object.keys(rows[0]) : [];
    printHTML(kind, `<h1>${esc(kind)}</h1><table><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map(r=>`<tr>${headers.map(h=>`<td>${esc(r[h])}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
  }
  function renderAdminImport(m=""){
    app.innerHTML = `<div class="sidebar-layout">${sidebar("admin","import")}<main class="main"><div class="headline"><h1 class="title">${t("importData")}</h1></div>${msg(m,true)}<div class="card card-pad"><form id="historical-import-form"><label>${t("importHistorical")}</label><textarea name="csv_text" placeholder="${esc(t("historicalHint"))}"></textarea><div class="row" style="margin-top:14px"><button class="btn btn-primary">${t("importData")}</button></div></form></div></main></div>`;
  }
  function renderAdminSettings(m=""){
    app.innerHTML = `<div class="sidebar-layout">${sidebar("admin","settings")}<main class="main"><div class="headline"><h1 class="title">${t("settings")}</h1></div>${msg(m,true)}<div class="card card-pad"><div class="note">${t("note")}</div></div></main></div>`;
  }

  async function render(){
    setDir();
    await loadMe();
    const r = route();

    if (r === "/"){
      app.innerHTML = publicWrap(`
        <div class="hero-grid">
          <div class="card card-pad">
            <h1 class="title">${t("landingTitle")}</h1>
            <p class="sub">${t("landingSub")}</p>
            <div class="note" style="margin-top:16px">${t("note")}</div>
          </div>
          <div class="card card-pad">
            <div class="tabs">
              <button class="tab active" data-route="#/dealer-login">${t("loginDealer")}</button>
              <button class="tab" data-route="#/dealer-register">${t("registerDealer")}</button>
              <button class="tab" data-route="#/verify">${t("verifyWarranty")}</button>
              <button class="tab" data-route="#/admin-login">${t("adminLogin")}</button>
            </div>
            <form id="dealer-login-form">
              <div class="grid-2">
                <div><label>${t("email")}</label><input name="email" type="email" required></div>
                <div><label>${t("phone")}</label><input name="phone" required></div>
                <div class="full"><label>${t("password")}</label><input name="password" type="password" required></div>
              </div>
              <div class="row" style="margin-top:14px">
                <button class="btn btn-primary">${t("login")}</button>
                <button type="button" class="btn btn-ghost" data-route="#/dealer-register">${t("registerDealer")}</button>
              </div>
            </form>
          </div>
        </div>`);
      return;
    }

    if (r === "/dealer-login"){ renderDealerLogin(); return; }
    if (r === "/dealer-register"){ renderDealerRegister(); return; }
    if (r === "/admin-login"){ renderAdminLogin(); return; }
    if (r === "/verify"){ renderVerify(); return; }
    if (r === "/logout"){ await supabase.auth.signOut(); location.hash = "#/"; return; }

    if (!state.session){ location.hash = "#/"; return; }

    if (state.role === "dealer"){
      if (r === "/dealer-dashboard"){
        const [{ data:rolls }, { data:warrs }] = await Promise.all([
          supabase.from("rolls").select("*").eq("dealer_id", state.me.id),
          supabase.from("warranties").select("*").eq("dealer_id", state.me.id)
        ]);
        const available = (rolls || []).filter(r=>r.status==="available").length;
        const used = (rolls || []).filter(r=>r.status==="used").length;
        app.innerHTML = `<div class="sidebar-layout">${sidebar("dealer","dashboard")}<main class="main"><div class="headline"><div><h1 class="title">${t("dashboard")}</h1><p class="sub">${esc(state.session.user.email)}</p></div><div class="note">${t("currentUser")}: ${esc(state.session.user.email)}</div></div>${state.me.status!=="active"?msg(t("accountInactive"),false):""}<div class="stats"><div class="stat"><div class="label">${t("availableRolls")}</div><div class="num">${available}</div></div><div class="stat"><div class="label">${t("usedRolls")}</div><div class="num">${used}</div></div><div class="stat"><div class="label">${t("totalWarranties")}</div><div class="num">${(warrs || []).length}</div></div><div class="stat"><div class="label">${t("status")}</div><div class="num">${esc(state.me.status)}</div></div></div></main></div>`;
        return;
      }
      if (r === "/dealer-new-warranty"){ renderDealerWarrantyNew(); return; }
      if (r === "/dealer-warranties"){
        const { data } = await supabase.from("warranties").select("*").eq("dealer_id", state.me.id).order("created_at", { ascending:false });
        app.innerHTML = `<div class="sidebar-layout">${sidebar("dealer","mine")}<main class="main"><div class="headline"><h1 class="title">${t("myWarranties")}</h1></div><div class="card card-pad table-wrap"><table><thead><tr><th>ID</th><th>${t("invoiceNumber")}</th><th>${t("rollNumber")}</th><th>${t("plateNumber")}</th><th>${t("installDate")}</th><th>${t("status")}</th><th>${t("edit")}</th></tr></thead><tbody>${(data || []).map(w=>`<tr><td>${esc(w.id)}</td><td>${esc(w.invoice_number)}</td><td>${esc(w.roll_number)}</td><td>${esc(w.plate_number)}</td><td>${esc(w.install_date)}</td><td>${esc(w.status)}</td><td>${canEditWarranty(w)?`<a class="btn btn-ghost" href="#/dealer-edit/${w.id}">${t("edit")}</a>`:"-"}</td></tr>`).join("") || `<tr><td colspan="7" class="muted">${t("noResults")}</td></tr>`}</tbody></table></div></main></div>`;
        return;
      }
      if (r.startsWith("/dealer-edit/")){ renderDealerWarrantyEdit(r.split("/").pop()); return; }
    }

    if (state.role === "admin"){
      if (r === "/admin-dashboard"){
        const [{ count:pending }, { count:active }, { count:rolls }, { count:warrCount }, { data:warrs }] = await Promise.all([
          supabase.from("dealers").select("*", { count:"exact", head:true }).eq("status","pending"),
          supabase.from("dealers").select("*", { count:"exact", head:true }).eq("status","active"),
          supabase.from("rolls").select("*", { count:"exact", head:true }),
          supabase.from("warranties").select("*", { count:"exact", head:true }),
          supabase.from("warranties").select("dealer_name,created_at")
        ]);
        const months = {}, dealerCounts = {};
        (warrs || []).forEach(w => {
          const m = (w.created_at || "").slice(0,7);
          months[m] = (months[m] || 0) + 1;
          dealerCounts[w.dealer_name] = (dealerCounts[w.dealer_name] || 0) + 1;
        });
        const monthEntries = Object.entries(months).sort((a,b)=>a[0].localeCompare(b[0]));
        const dealerEntries = Object.entries(dealerCounts).sort((a,b)=>b[1]-a[1]).slice(0,5);
        const maxM = Math.max(1, ...monthEntries.map(x=>x[1]), 1);
        const maxD = Math.max(1, ...dealerEntries.map(x=>x[1]), 1);
        app.innerHTML = `<div class="sidebar-layout">${sidebar("admin","dashboard")}<main class="main"><div class="headline"><div><h1 class="title">${t("dashboard")}</h1><p class="sub">${esc(state.session.user.email)}</p></div><div class="note">${t("currentUser")}: ${esc(state.session.user.email)}</div></div><div class="stats"><div class="stat"><div class="label">${t("pendingDealers")}</div><div class="num">${pending || 0}</div></div><div class="stat"><div class="label">${t("activeDealers")}</div><div class="num">${active || 0}</div></div><div class="stat"><div class="label">${t("totalRolls")}</div><div class="num">${rolls || 0}</div></div><div class="stat"><div class="label">${t("totalWarranties")}</div><div class="num">${warrCount || 0}</div></div></div><div class="charts" style="margin-top:18px"><div class="chart-card"><h3>${t("monthlyWarranties")}</h3><div class="bar-grid">${monthEntries.map(([m,c])=>`<div class="bar-col"><div class="bar" style="height:${Math.round(c/maxM*180)}px"></div><small>${esc(m)}</small><strong>${c}</strong></div>`).join("") || `<div class="note">${t("noResults")}</div>`}</div></div><div class="chart-card"><h3>${t("topDealers")}</h3>${dealerEntries.map(([n,c])=>`<div class="hbar-row"><div>${esc(n)}</div><div class="hbar-wrap"><div class="hbar" style="width:${Math.round(c/maxD*100)}%"></div></div><strong>${c}</strong></div>`).join("") || `<div class="note">${t("noResults")}</div>`}</div></div></main></div>`;
        return;
      }
      if (r === "/admin-dealers"){ renderAdminDealers(); return; }
      if (r === "/admin-rolls"){ renderAdminRolls(); return; }
      if (r === "/admin-warranties"){
        const { data } = await supabase.from("warranties").select("*").order("created_at", { ascending:false });
        app.innerHTML = `<div class="sidebar-layout">${sidebar("admin","warranties")}<main class="main"><div class="headline"><h1 class="title">${t("warranties")}</h1></div><div class="card card-pad table-wrap"><table><thead><tr><th>ID</th><th>${t("invoiceNumber")}</th><th>${t("dealer")}</th><th>${t("rollNumber")}</th><th>${t("plateNumber")}</th><th>${t("status")}</th><th>${t("edit")}</th></tr></thead><tbody>${(data || []).map(w=>`<tr><td>${esc(w.id)}</td><td>${esc(w.invoice_number)}</td><td>${esc(w.dealer_name)}</td><td>${esc(w.roll_number)}</td><td>${esc(w.plate_number)}</td><td>${esc(w.status)}</td><td><button class="btn btn-ghost" data-open-warranty="${esc(w.id)}">${t("edit")}</button></td></tr>`).join("") || `<tr><td colspan="7" class="muted">${t("noResults")}</td></tr>`}</tbody></table></div><div id="modal-root"></div></main></div>`;
        return;
      }
      if (r === "/admin-reports"){
        app.innerHTML = `<div class="sidebar-layout">${sidebar("admin","reports")}<main class="main"><div class="headline"><h1 class="title">${t("reports")}</h1></div><div class="card card-pad"><div class="toolbar"><button class="btn btn-primary" data-export="dealers">${t("dealers")}</button><button class="btn btn-primary" data-export="rolls">${t("rolls")}</button><button class="btn btn-primary" data-export="warranties">${t("warranties")}</button><button class="btn btn-primary" data-export="used_rolls">${t("usedRolls")}</button><button class="btn btn-ghost" data-print="dealers">${t("downloadPdf")} Dealers</button><button class="btn btn-ghost" data-print="rolls">${t("downloadPdf")} Rolls</button><button class="btn btn-ghost" data-print="warranties">${t("downloadPdf")} Warranties</button><button class="btn btn-ghost" data-print="used_rolls">${t("downloadPdf")} Used</button></div></div></main></div>`;
        return;
      }
      if (r === "/admin-import"){ renderAdminImport(); return; }
      if (r === "/admin-settings"){ renderAdminSettings(); return; }
    }

    location.hash = "#/";
  }

  document.addEventListener("click", async (e) => {
    if (e.target.id === "toggle-lang"){
      state.lang = state.lang === "ar" ? "en" : "ar";
      localStorage.setItem("zan_lang", state.lang);
      render();
    }
    const routeBtn = e.target.closest("[data-route]");
    if (routeBtn) location.hash = routeBtn.dataset.route;
    if (e.target.matches("[data-activate]")) await updateDealerStatus(e.target.dataset.activate, "active");
    if (e.target.matches("[data-deactivate]")) await updateDealerStatus(e.target.dataset.deactivate, "inactive");
    if (e.target.matches("[data-open-warranty]")) await openWarranty(e.target.dataset.openWarranty);
    if (e.target.matches("[data-close-modal]")) document.getElementById("modal-root")?.replaceChildren();
    if (e.target.matches("[data-open-invoice]")) await openInvoice(e.target.dataset.openInvoice);
    if (e.target.matches("[data-print-warranty]")) await printWarranty(e.target.dataset.printWarranty);
    if (e.target.matches("[data-export]")) await exportTable(e.target.dataset.export);
    if (e.target.matches("[data-print]")) await printTable(e.target.dataset.print);
    if (e.target.id === "admin-signup-btn") await adminSignupFromForm();
  });

  document.addEventListener("change", (e) => {
    if (e.target.matches("input[type='file']")) previewInput(e.target);
  });

  document.addEventListener("submit", async (e) => {
    if (e.target.id === "dealer-register-form"){ e.preventDefault(); await dealerRegister(new FormData(e.target)); }
    if (e.target.id === "dealer-login-form"){ e.preventDefault(); await dealerLogin(new FormData(e.target)); }
    if (e.target.id === "admin-login-form"){ e.preventDefault(); await adminLogin(new FormData(e.target)); }
    if (e.target.id === "verify-form"){ e.preventDefault(); await verifySearch(new FormData(e.target)); }
    if (e.target.id === "add-rolls-form"){ e.preventDefault(); await addRolls(new FormData(e.target)); }
    if (e.target.id === "historical-import-form"){ e.preventDefault(); await importHistorical(new FormData(e.target)); }
    if (e.target.id === "warranty-new-form"){ e.preventDefault(); await saveWarranty(e.target); }
    if (e.target.id === "warranty-edit-form"){ e.preventDefault(); await updateWarranty(e.target); }
  });

  supabase.auth.onAuthStateChange(async () => {
    await loadMe();
    render();
  });

  render();
})();
