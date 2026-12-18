import type { Team } from '../types';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function exportTeamEvidencePdf(team: Team): void {
  const memberName = (userId: string) =>
    team.members.find((m) => m.user_id === userId)?.name ?? userId;

  const doneTasks = team.tasks.filter((t) => t.status === 'done');
  const today = new Date().toLocaleDateString('vi-VN');

  const contribRows = team.contributions
    .map((c) => {
      const scoreText = c.score !== null ? `${c.score}/100` : 'Chưa đủ dữ liệu (< 3 việc)';
      const breakdownText =
        c.breakdown.length > 0
          ? c.breakdown.map((b) => `${escapeHtml(b.label)}: +${b.value}`).join(' · ')
          : '—';
      const note = c.verification_note || (team.members.length === 1 ? 'Chưa có người xác nhận độc lập' : 'Nhóm xác nhận');
      return `
        <tr>
          <td><strong>${escapeHtml(memberName(c.user_id))}</strong></td>
          <td>${c.basis.tasks_done}/${c.basis.tasks_total} việc</td>
          <td><strong>${escapeHtml(scoreText)}</strong></td>
          <td>${breakdownText}</td>
          <td><span class="tag">${escapeHtml(note)}</span></td>
        </tr>
      `;
    })
    .join('');

  const taskRows = doneTasks
    .map(
      (t, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${escapeHtml(t.title)}</strong>${t.description ? `<div class="muted">${escapeHtml(t.description)}</div>` : ''}</td>
        <td>${escapeHtml(memberName(t.assignee_id))}</td>
        <td>${t.weight}</td>
        <td>${t.approved_by ? escapeHtml(memberName(t.approved_by)) : 'Nhóm xác nhận'}</td>
      </tr>
    `
    )
    .join('');

  const html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>Phiếu Minh Chứng Đóng Góp — ${escapeHtml(team.name)}</title>
  <style>
    @page { size: A4; margin: 16mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', Roboto, Arial, sans-serif;
      color: #0f172a;
      line-height: 1.5;
      margin: 0;
      padding: 0;
      background: #ffffff;
    }
    .header {
      border-bottom: 2px solid #4f46e5;
      padding-bottom: 12px;
      margin-bottom: 16px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
    }
    h1 { margin: 0 0 4px; font-size: 20px; color: #1e1b4b; }
    h2 { margin: 18px 0 8px; font-size: 14px; text-transform: uppercase; letter-spacing: 0.04em; color: #4f46e5; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
    .meta { font-size: 12.5px; color: #475569; }
    .badge {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 999px;
      background: #eef2ff;
      color: #3730a3;
      border: 1px solid #c7d2fe;
      font-size: 11px;
      font-weight: 700;
    }
    .tag {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 6px;
      background: #ecfdf5;
      color: #065f46;
      border: 1px solid #a7f3d0;
      font-size: 11px;
      font-weight: 600;
    }
    .box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 10px 14px;
      font-size: 12.5px;
      margin-bottom: 10px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      margin-top: 6px;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 7px 9px;
      text-align: left;
      vertical-align: top;
    }
    th {
      background: #f1f5f9;
      font-weight: 700;
      color: #1e293b;
    }
    .muted { color: #64748b; font-size: 11px; margin-top: 2px; }
    .footer {
      margin-top: 22px;
      padding-top: 10px;
      border-top: 1px dashed #cbd5e1;
      font-size: 11px;
      color: #64748b;
      display: flex;
      justify-content: space-between;
      gap: 12px;
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>PHIẾU MINH CHỨNG ĐÓNG GÓP NHÓM</h1>
      <div class="meta">
        <strong>Nhóm:</strong> ${escapeHtml(team.name)} ·
        <strong>Cuộc thi:</strong> ${escapeHtml(team.contest_title || team.contest_id)}
      </div>
      <div class="meta">Ngày xuất phiếu: ${escapeHtml(today)}</div>
    </div>
    <span class="badge">Nguồn: Nhóm xác nhận</span>
  </div>

  <div class="box">
    <div><strong>Đề tài dự thi:</strong> ${escapeHtml(team.topic?.title || 'Chưa ghi nhận tên đề tài')}</div>
    ${team.topic?.summary ? `<div class="muted" style="margin-top:4px">${escapeHtml(team.topic.summary)}</div>` : ''}
    ${team.submission_link ? `<div style="margin-top:6px"><strong>Liên kết bài nộp:</strong> ${escapeHtml(team.submission_link)}</div>` : ''}
  </div>

  <h2>1. Tổng hợp điểm đóng góp từng thành viên</h2>
  ${
    team.contributions.length > 0
      ? `<table>
          <thead>
            <tr>
              <th>Thành viên</th>
              <th>Cơ sở hoàn thành</th>
              <th>Điểm đóng góp</th>
              <th>Chi tiết tính điểm</th>
              <th>Xác nhận</th>
            </tr>
          </thead>
          <tbody>${contribRows}</tbody>
        </table>`
      : `<div class="box">Chưa có bảng điểm đóng góp được xác nhận.</div>`
  }

  <h2>2. Danh sách đầu việc đã hoàn thành và được duyệt (${doneTasks.length}/${team.tasks.length})</h2>
  ${
    doneTasks.length > 0
      ? `<table>
          <thead>
            <tr>
              <th>#</th>
              <th>Đầu việc</th>
              <th>Người phụ trách</th>
              <th>Trọng số</th>
              <th>Người duyệt</th>
            </tr>
          </thead>
          <tbody>${taskRows}</tbody>
        </table>`
      : `<div class="box">Chưa có đầu việc nào được duyệt hoàn thành.</div>`
  }

  <div class="footer">
    <div>Hustly AI Agent · Phiếu minh chứng trích xuất từ dữ liệu đã qua duyệt (Human-in-the-Loop).</div>
    <div>Lưu ý: Điểm đóng góp phản ánh khối lượng công việc do nhóm xác nhận, không thay thế đánh giá độc lập của BTC.</div>
  </div>
  <script>
    window.onload = function() { window.print(); };
  </script>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=920,height=780');
  if (!win) {
    throw new Error('Trình duyệt đã chặn cửa sổ bật lên. Hãy cho phép popup để xuất file minh chứng PDF.');
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
}
