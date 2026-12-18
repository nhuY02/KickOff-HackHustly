import { Award, Code2, HelpCircle, UserCheck, Users } from 'lucide-react';
import type { EvidenceSource } from '../types';

export function SourceBadge({ source }: { source?: EvidenceSource | string | null }) {
  if (source === 'organizer') {
    return (
      <span className="badge badge-success" title="Độ tin cậy cao (trọng số 1,0)">
        <Award size={12} />
        BTC xác nhận
      </span>
    );
  }
  if (source === 'github') {
    return (
      <span className="badge badge-info" title="Độ tin cậy vừa (trọng số 0,7)">
        <Code2 size={12} />
        GitHub
      </span>
    );
  }
  if (source === 'team') {
    return (
      <span className="badge badge-warn" title="Do nhóm xác nhận sau khi nộp bài (chưa phải xác minh độc lập)">
        <Users size={12} />
        Nhóm xác nhận
      </span>
    );
  }
  if (source === 'self') {
    return (
      <span className="badge badge-neutral" title="Nguồn tự khai (trọng số 0,4)">
        <UserCheck size={12} />
        Tự khai
      </span>
    );
  }
  return (
    <span className="badge badge-warn">
      <HelpCircle size={12} />
      Chưa rõ
    </span>
  );
}
