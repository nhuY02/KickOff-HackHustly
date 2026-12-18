import { describe, expect, it } from 'vitest';
import type { ApprovalCard, Competition, RecommendationCard, TeamTask } from '../types';
import { computeInformationGain } from './scoringEngine';
import { calculateContributionScore, mockAgentApi } from './mockAgentApi';

describe('Hustly AI Agent Engine & HITL Rules', () => {
  it('computes information gain ≈ 0.92 for 3 tied competitions when A & B require pitch, C does not, ε = 0', () => {
    const comps: Competition[] = [
      {
        id: 'A',
        title: 'Comp A',
        tags: [],
        required_skills: ['pitch'],
        eligible_years: [1, 2, 3, 4],
        deadline: '2026-12-30',
        prize: '10M',
        is_mock: true,
      },
      {
        id: 'B',
        title: 'Comp B',
        tags: [],
        required_skills: ['pitch'],
        eligible_years: [1, 2, 3, 4],
        deadline: '2026-12-30',
        prize: '10M',
        is_mock: true,
      },
      {
        id: 'C',
        title: 'Comp C',
        tags: [],
        required_skills: ['python'],
        eligible_years: [1, 2, 3, 4],
        deadline: '2026-12-30',
        prize: '10M',
        is_mock: true,
      },
    ];

    const gain = computeInformationGain(
      comps.map((competition) => ({ competition, score: 50 })),
      'pitch',
      0
    );

    expect(gain).toBeCloseTo(0.9183, 2);
  });

  it('produces two different tool chains for two different user requests', async () => {
    await mockAgentApi.loginDemo('it');
    let run1 = await mockAgentApi.startAgentRun('Cuộc thi nào hợp với mình?');
    while (run1.status === 'running') {
      run1 = await mockAgentApi.getAgentRun(run1.id);
    }

    let run2 = await mockAgentApi.startAgentRun('Viết case study cho cuộc mình vừa thi');
    while (run2.status === 'running') {
      run2 = await mockAgentApi.getAgentRun(run2.id);
    }

    const tools1 = run1.steps.map((s) => s.tool);
    const tools2 = run2.steps.map((s) => s.tool);
    expect(tools1).toContain('search_competitions');
    expect(tools2).toContain('draft_case_study');
    expect(tools2).toContain('publish_portfolio');
    expect(tools1).not.toEqual(tools2);
  });

  it('does not mutate portfolio when HITL approval is rejected, and executes approval only once', async () => {
    await mockAgentApi.loginDemo('it');
    const beforePortfolio = (await mockAgentApi.getPortfolio()).items.length;

    // 1. Reject case
    let runReject = await mockAgentApi.startAgentRun('Viết case study cho cuộc mình vừa thi');
    while (runReject.status === 'running') {
      runReject = await mockAgentApi.getAgentRun(runReject.id);
    }
    const rejectApproval = runReject.cards.find((c): c is ApprovalCard => c.type === 'approval')!;
    await mockAgentApi.decideApproval(rejectApproval.approval_id, {
      decision: 'reject',
      edited: null,
    });
    expect((await mockAgentApi.getPortfolio()).items.length).toBe(beforePortfolio);

    // 2. Approve case + verify second execution is blocked
    let runApprove = await mockAgentApi.startAgentRun('Viết case study cho cuộc mình vừa thi');
    while (runApprove.status === 'running') {
      runApprove = await mockAgentApi.getAgentRun(runApprove.id);
    }
    const approveCard = runApprove.cards.find((c): c is ApprovalCard => c.type === 'approval')!;
    await mockAgentApi.decideApproval(approveCard.approval_id, {
      decision: 'approve',
      edited: null,
    });
    expect((await mockAgentApi.getPortfolio()).items.length).toBe(beforePortfolio + 1);

    await expect(
      mockAgentApi.decideApproval(approveCard.approval_id, { decision: 'approve', edited: null })
    ).rejects.toThrow();
  });

  it('personalizes recommendations differently for IT vs Marketing, tags newbie challenges, and updates score on behavior', async () => {
    // 1. IT profile (year 4, career goal)
    await mockAgentApi.loginDemo('it');
    let runIt = await mockAgentApi.startAgentRun('Cuộc thi nào hợp với mình?');
    while (runIt.status === 'running') runIt = await mockAgentApi.getAgentRun(runIt.id);
    const itRecs = runIt.cards.filter((c): c is RecommendationCard => c.type === 'recommendation');
    expect(itRecs.length).toBeGreaterThan(0);
    const itTopId = itRecs[0].competition_id;
    const itTopScoreBefore = itRecs[0].score!;
    expect(itRecs[0].breakdown && itRecs[0].breakdown.length > 0).toBe(true);

    // Dismissing top competition lowers its score via 0.5/0.3/0.2 behavior formula
    await mockAgentApi.recordBehavior(itTopId, 'dismiss');
    let runItAfter = await mockAgentApi.startAgentRun('Cuộc thi nào hợp với mình?');
    while (runItAfter.status === 'running') runItAfter = await mockAgentApi.getAgentRun(runItAfter.id);
    const itAfterRecs = runItAfter.cards.filter((c): c is RecommendationCard => c.type === 'recommendation');
    const dismissedRec = itAfterRecs.find((r) => r.competition_id === itTopId);
    if (dismissedRec) {
      expect(dismissedRec.score!).toBeLessThan(itTopScoreBefore);
    }

    // 2. Marketing profile produces a different top competition
    await mockAgentApi.loginDemo('marketing');
    let runMkt = await mockAgentApi.startAgentRun('Cuộc thi nào hợp với mình?');
    while (runMkt.status === 'running') runMkt = await mockAgentApi.getAgentRun(runMkt.id);
    const mktRecs = runMkt.cards.filter((c): c is RecommendationCard => c.type === 'recommendation');
    expect(mktRecs[0].competition_id).not.toBe(itTopId);

    // 3. Newbie (year 1, experience goal) prioritizes beginner competition and tags challenge ones
    await mockAgentApi.loginDemo('newbie');
    let runNewbie = await mockAgentApi.startAgentRun('Cuộc thi nào hợp với mình?');
    while (runNewbie.status === 'running') runNewbie = await mockAgentApi.getAgentRun(runNewbie.id);
    const newbieRecs = runNewbie.cards.filter((c): c is RecommendationCard => c.type === 'recommendation');
    expect(newbieRecs[0].position_badge).toBe('Vừa sức để bắt đầu');
    expect(newbieRecs[0].competitiveness_note).toBe('Chưa đủ dữ liệu');
  });

  it('computes team contribution score via Section 7 formula and hides score when < 3 done tasks', () => {
    const mkTask = (
      id: string,
      assignee_id: string,
      weight: number,
      status: TeamTask['status']
    ): TeamTask => ({
      id,
      plan_id: 'plan-test',
      title: `Task ${id}`,
      assignee_id,
      weight,
      status,
      skill_codes: [],
    });

    // Less than 3 done tasks in team -> score is null (Chưa đủ dữ liệu)
    const lowTasks: TeamTask[] = [
      mkTask('1', 'it', 1, 'done'),
      mkTask('2', 'it', 1, 'done'),
      mkTask('3', 'marketing', 1, 'todo'),
    ];
    const low = calculateContributionScore({ tasks: lowTasks, userId: 'it', memberCount: 2 });
    expect(low.score).toBeNull();
    expect(low.source).toBe('team');

    // 3 of 4 assigned done for 'it' (weight 3/4 = 0.75), total plan weight = 6, 2 members:
    // share = min(1, (3/6) * 2) = 1.0 -> 0.6*75 + 0.4*100 = 45 + 40 = 85
    const normalTasks: TeamTask[] = [
      mkTask('1', 'it', 1, 'done'),
      mkTask('2', 'it', 1, 'done'),
      mkTask('3', 'it', 1, 'done'),
      mkTask('4', 'it', 1, 'todo'),
      mkTask('5', 'marketing', 2, 'done'),
    ];
    const normal = calculateContributionScore({
      tasks: normalTasks,
      userId: 'it',
      memberCount: 2,
    });
    expect(normal.score).toBe(85);
    expect(normal.basis).toEqual({ tasks_done: 3, tasks_total: 4 });

    // Share capped at 1 even when member did more than average share
    const cappedTasks: TeamTask[] = [
      mkTask('1', 'it', 2, 'done'),
      mkTask('2', 'it', 2, 'done'),
      mkTask('3', 'marketing', 1, 'done'),
    ];
    const capped = calculateContributionScore({
      tasks: cappedTasks,
      userId: 'it',
      memberCount: 3,
    });
    expect(capped.score).toBe(100);
  });

  it('enforces CV consent default=false and HITL approval for team plan and task progress', async () => {
    await mockAgentApi.loginDemo('it');
    const comps = (await mockAgentApi.getCompetitions()).items;
    const team = await mockAgentApi.createTeam(comps[0].id);
    expect(team.status).toBe('forming');
    expect(team.members.length).toBe(1);

    // Invite marketing member -> cv_consent must default to false
    const withMember = await mockAgentApi.inviteTeamMember(team.id, 'marketing');
    const invited = withMember.members.find((m) => m.user_id === 'marketing');
    expect(invited).toBeDefined();
    expect(invited?.cv_consent).toBe(false);

    // Agent proposes plan -> waiting_approval, backlog NOT yet mutated
    let planRun = await mockAgentApi.startAgentRun('Phân tích nhóm và lập kế hoạch thi đấu cho nhóm');
    while (planRun.status === 'running') {
      planRun = await mockAgentApi.getAgentRun(planRun.id);
    }
    expect(planRun.status).toBe('waiting_approval');
    const planApproval = planRun.cards.find((c): c is ApprovalCard => c.type === 'approval');
    expect(planApproval?.tool).toBe('save_team_plan');
    expect((await mockAgentApi.getTeam(team.id)).plan).toBeNull();

    // Approve plan -> backlog populated
    await mockAgentApi.decideApproval(planApproval!.approval_id, {
      decision: 'approve',
      edited: null,
    });
    const plannedTeam = await mockAgentApi.getTeam(team.id);
    expect(plannedTeam.plan).not.toBeNull();
    expect(plannedTeam.tasks.length).toBeGreaterThanOrEqual(3);

    // Send progress message -> creates report_task_done approval (HITL)
    const firstTask = plannedTeam.tasks[0];
    const progressRun = await mockAgentApi.sendTeamProgressMessage(
      team.id,
      `Mình đã làm xong ${firstTask.title}`
    );
    expect(progressRun.status).toBe('waiting_approval');
    const doneApproval = progressRun.cards.find((c): c is ApprovalCard => c.type === 'approval');
    expect(doneApproval?.tool).toBe('report_task_done');

    // Approve task done -> task status becomes 'done'
    await mockAgentApi.decideApproval(doneApproval!.approval_id, {
      decision: 'approve',
      edited: null,
    });
    const afterDone = await mockAgentApi.getTeam(team.id);
    expect(afterDone.tasks.find((t) => t.id === firstTask.id)?.status).toBe('done');

    // Submit work -> status becomes 'submitted'
    const submitted = await mockAgentApi.submitTeamWork(team.id, 'https://github.com/demo/submission');
    expect(submitted.status).toBe('submitted');
    expect(submitted.submission_link).toBe('https://github.com/demo/submission');
  });
});
