import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Não autenticado" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    const emailFrom = Deno.env.get("ATLAS_EMAIL_FROM") || "ATLAS <onboarding@resend.dev>";

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: userErr,
    } = await userClient.auth.getUser();
    if (userErr || !user || !user.email) {
      return new Response(JSON.stringify({ error: "Sessão inválida" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const weekStartDate = typeof body.weekStartDate === "string" ? body.weekStartDate : null;
    if (!weekStartDate) {
      return new Response(JSON.stringify({ error: "weekStartDate é obrigatório" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: report, error: repErr } = await userClient
      .from("weekly_reports")
      .select("*")
      .eq("week_start_date", weekStartDate)
      .maybeSingle();

    if (repErr || !report) {
      return new Response(JSON.stringify({ error: "Relatório semanal não encontrado" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!resendApiKey) {
      return new Response(
        JSON.stringify({
          sent: false,
          message:
            "Edge Function ativa, porém a secret RESEND_API_KEY ainda não foi configurada no Supabase.",
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const metrics = report.metrics ?? {};
    const insights: string[] = Array.isArray(report.insights) ? report.insights : [];
    const studyHours = ((metrics.studyMinutes ?? 0) / 60).toFixed(1);

    const html = `
      <div style="font-family: Inter, Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #090D16; color: #F8FAFC; padding: 28px; border-radius: 16px;">
        <h1 style="margin: 0 0 6px; color: #38BDF8; font-size: 22px;">ATLAS — Resumo da Semana</h1>
        <p style="margin: 0 0 20px; color: #94A3B8; font-size: 13px;">
          Semana de ${report.week_start_date} até ${report.week_end_date}
        </p>
        <div style="background: #131B2E; padding: 16px; border-radius: 12px; margin-bottom: 16px;">
          <p style="margin: 4px 0; font-size: 14px;"><strong>Tarefas concluídas:</strong> ${metrics.completedTasks ?? 0} de ${metrics.totalTasks ?? 0} (${metrics.completionRate ?? 0}%)</p>
          <p style="margin: 4px 0; font-size: 14px;"><strong>Horas de estudo:</strong> ${studyHours}h</p>
          <p style="margin: 4px 0; font-size: 14px;"><strong>Média diária de produtividade:</strong> ${metrics.dailyAverageScore ?? 0}/100</p>
        </div>
        <h2 style="font-size: 15px; margin: 16px 0 8px; color: #10B981;">Observações reais da semana</h2>
        <ul style="padding-left: 18px; color: #E2E8F0; font-size: 13px; line-height: 1.6;">
          ${insights.map((line) => `<li>${line}</li>`).join("")}
        </ul>
      </div>
    `;

    const resendRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: emailFrom,
        to: [user.email],
        subject: `ATLAS • Resumo da Semana (${report.week_start_date} a ${report.week_end_date})`,
        html,
      }),
    });

    if (!resendRes.ok) {
      const errText = await resendRes.text();
      return new Response(JSON.stringify({ sent: false, error: errText }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    await userClient
      .from("weekly_reports")
      .update({ email_sent_at: new Date().toISOString() })
      .eq("id", report.id);

    return new Response(JSON.stringify({ sent: true }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Erro interno" }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
