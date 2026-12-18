import type { CaseStudy, Profile } from '../types';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sourceLabel(source?: string): string {
  if (source === 'organizer') return 'BTC xác nhận';
  if (source === 'github') return 'GitHub';
  return 'Tự khai';
}

/**
 * Generates a clean, ATS-friendly A4 Vietnamese CV / Portfolio document
 * with full Unicode diacritics and opens the browser's native Save-as-PDF dialog.
 */
export function exportPortfolioAsPdf(profile: Profile, portfolio: CaseStudy[]): void {
  const win = window.open('', '_blank', 'width=900,height=1100');
  if (!win) {
    window.alert('Trình duyệt đang chặn cửa sổ bật lên. Vui lòng cho phép pop-up để xuất PDF.');
    return;
  }

  const socialHtml = profile.social_links
    .map(
      (link) =>
        `<a href="${escapeHtml(link.url)}" target="_blank" rel="noreferrer">${escapeHtml(link.label)}: ${escapeHtml(link.url)}</a>`
    )
    .join(' · ');

  const skillsHtml = profile.skillset
    .map((s) => `<span class="chip">${escapeHtml(s)}</span>`)
    .join('');

  const domainsHtml = profile.domains.map((d) => escapeHtml(d)).join(' · ');

  const caseStudiesHtml =
    portfolio.length > 0
      ? portfolio
          .map((cs) => {
            const techHtml = (cs.tech_stack ?? [])
              .map((t) => `<span class="chip chip-soft">${escapeHtml(t)}</span>`)
              .join('');
            const claimsHtml = cs.claims
              .map(
                (cl) =>
                  `<li><span class="src-tag">${escapeHtml(sourceLabel(cl.source))}</span> ${escapeHtml(cl.text)}</li>`
              )
              .join('');
            return `
              <div class="entry">
                <div class="entry-head">
                  <h3>${escapeHtml(cs.title ?? `Case Study #${cs.id}`)}</h3>
                  ${cs.published_at ? `<span class="meta">${escapeHtml(cs.published_at)}</span>` : ''}
                </div>
                ${techHtml ? `<div class="chip-row">${techHtml}</div>` : ''}
                <ul>${claimsHtml}</ul>
              </div>
            `;
          })
          .join('')
      : '<p class="muted">Chưa có Case Study nào được duyệt trong Portfolio.</p>';

  const projectsHtml =
    profile.projects.length > 0
      ? profile.projects
          .map((p) => {
            const techHtml = p.tech_stack
              .map((t) => `<span class="chip chip-soft">${escapeHtml(t)}</span>`)
              .join('');
            return `
              <div class="entry">
                <div class="entry-head">
                  <h3>${escapeHtml(p.title)}</h3>
                  <span class="meta">${escapeHtml(p.role)}</span>
                </div>
                <p>${escapeHtml(p.summary)}</p>
                ${techHtml ? `<div class="chip-row">${techHtml}</div>` : ''}
                ${p.repo_url ? `<div class="repo-link">Mã nguồn: ${escapeHtml(p.repo_url)}</div>` : ''}
              </div>
            `;
          })
          .join('')
      : '<p class="muted">Chưa có dự án cá nhân nào được khai báo.</p>';

  const historyHtml =
    profile.competitions_history.length > 0
      ? profile.competitions_history
          .map(
            (h) => `
            <div class="entry compact">
              <div class="entry-head">
                <h3>${escapeHtml(h.title)}</h3>
                <span class="meta">${h.role === 'organizer' ? 'Ban tổ chức' : 'Thí sinh'} · ${h.year}</span>
              </div>
              <p><strong>${escapeHtml(h.result)}</strong>${
                h.source ? ` <span class="src-tag">${escapeHtml(sourceLabel(h.source))}</span>` : ''
              }</p>
            </div>
          `
          )
          .join('')
      : '<p class="muted">Chưa có lịch sử cuộc thi.</p>';

  const docTitle = `CV_Portfolio_${profile.name.replace(/\s+/g, '_')}`;

  const html = `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="UTF-8" />
    <title>${escapeHtml(docTitle)}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
    <style>
      @page { size: A4; margin: 14mm; }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        font-family: 'Be Vietnam Pro', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        color: #0f172a;
        background: #f1f5f9;
        line-height: 1.5;
        font-size: 13px;
      }
      .toolbar {
        position: sticky;
        top: 0;
        background: #0f172a;
        color: #f8fafc;
        padding: 10px 20px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      .toolbar button {
        background: #4f46e5;
        color: #fff;
        border: none;
        border-radius: 8px;
        padding: 8px 16px;
        font-family: inherit;
        font-weight: 600;
        font-size: 13px;
        cursor: pointer;
      }
      .page {
        width: 210mm;
        min-height: 297mm;
        margin: 18px auto;
        background: #ffffff;
        padding: 18mm 18mm 16mm;
        box-shadow: 0 8px 30px rgba(15, 23, 42, 0.12);
      }
      header {
        border-bottom: 2px solid #4f46e5;
        padding-bottom: 12px;
        margin-bottom: 16px;
      }
      h1 {
        margin: 0;
        font-size: 24px;
        font-weight: 800;
        letter-spacing: -0.02em;
        color: #0f172a;
      }
      .subtitle {
        margin-top: 4px;
        font-size: 13.5px;
        font-weight: 600;
        color: #4f46e5;
      }
      .contact {
        margin-top: 8px;
        font-size: 12px;
        color: #475569;
        display: flex;
        flex-wrap: wrap;
        gap: 6px 14px;
      }
      .contact a { color: #1d4ed8; text-decoration: none; }
      section { margin-bottom: 16px; }
      h2 {
        margin: 0 0 8px;
        font-size: 12.5px;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: #334155;
        border-bottom: 1px solid #e2e8f0;
        padding-bottom: 4px;
      }
      h3 { margin: 0; font-size: 13.5px; font-weight: 700; color: #0f172a; }
      p { margin: 4px 0 0; color: #334155; }
      .muted { color: #64748b; font-style: italic; }
      .chip-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
      .chip {
        display: inline-block;
        padding: 3px 9px;
        border-radius: 999px;
        background: #eef2ff;
        color: #3730a3;
        font-size: 11.5px;
        font-weight: 600;
      }
      .chip-soft { background: #f1f5f9; color: #334155; }
      .src-tag {
        display: inline-block;
        padding: 1px 6px;
        border-radius: 4px;
        background: #ecfdf5;
        color: #065f46;
        border: 1px solid #a7f3d0;
        font-size: 10.5px;
        font-weight: 700;
        margin-right: 4px;
      }
      .entry { margin-bottom: 12px; break-inside: avoid; }
      .entry.compact { margin-bottom: 8px; }
      .entry-head {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 12px;
      }
      .meta { font-size: 11.5px; color: #64748b; white-space: nowrap; font-weight: 600; }
      ul { margin: 6px 0 0; padding-left: 18px; }
      li { margin-bottom: 4px; color: #1e293b; }
      .repo-link { margin-top: 4px; font-size: 11.5px; color: #1d4ed8; }
      footer {
        margin-top: 20px;
        padding-top: 8px;
        border-top: 1px solid #e2e8f0;
        font-size: 11px;
        color: #64748b;
        display: flex;
        justify-content: space-between;
      }
      @media print {
        body { background: #fff; }
        .toolbar { display: none; }
        .page { width: auto; min-height: auto; margin: 0; padding: 0; box-shadow: none; }
      }
    </style>
  </head>
  <body>
    <div class="toolbar">
      <span>Bản xem trước CV / Portfolio — Chọn <strong>Save as PDF</strong> (Lưu dưới dạng PDF) trong hộp thoại in.</span>
      <button type="button" onclick="window.print()">Lưu thành PDF / In</button>
    </div>
    <main class="page">
      <header>
        <h1>${escapeHtml(profile.name)}</h1>
        <div class="subtitle">${domainsHtml || 'Hồ sơ năng lực sinh viên'}</div>
        <div class="contact">
          <span>Trường: ${escapeHtml(profile.school)}</span>
          <span>Khu vực: ${escapeHtml(profile.province)}</span>
          <span>Ngày sinh: ${escapeHtml(profile.dob)}</span>
          ${socialHtml ? `<span>${socialHtml}</span>` : ''}
        </div>
      </header>

      <section>
        <h2>Giới thiệu</h2>
        <p>${escapeHtml(profile.bio)}</p>
      </section>

      <section>
        <h2>Kỹ năng nổi bật</h2>
        <div class="chip-row">${skillsHtml}</div>
      </section>

      <section>
        <h2>Portfolio &amp; Case Studies (đã đối chiếu bằng chứng)</h2>
        ${caseStudiesHtml}
      </section>

      <section>
        <h2>Dự án cá nhân</h2>
        ${projectsHtml}
      </section>

      <section>
        <h2>Thành tích &amp; Hoạt động cuộc thi</h2>
        ${historyHtml}
      </section>

      <footer>
        <span>Xuất từ HustlySpace Portfolio</span>
        <span>Ngày xuất: ${new Date().toLocaleDateString('vi-VN')}</span>
      </footer>
    </main>
    <script>
      window.addEventListener('load', () => {
        setTimeout(() => window.print(), 350);
      });
    </script>
  </body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}
