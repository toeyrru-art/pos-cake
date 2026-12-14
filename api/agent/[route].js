import { createClient } from '@supabase/supabase-js';

function getSupabaseClient() {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    '';

  if (!url || !key) {
    return null;
  }
  return createClient(url, key);
}

function getTodayBangkok() {
  const now = new Date();
  const bangkok = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Bangkok' }));
  const yyyy = bangkok.getFullYear();
  const mm = String(bangkok.getMonth() + 1).padStart(2, '0');
  const dd = String(bangkok.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const { route } = req.query;
  const supabase = getSupabaseClient();

  if (!supabase) {
    return res.status(500).json({
      ok: false,
      error: 'Missing Supabase environment variables (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY)'
    });
  }

  try {
    // 1. GET /api/agent/status
    if (req.method === 'GET' && route === 'status') {
      const { error } = await supabase.from('products').select('id').limit(1);
      if (error) {
        return res.status(500).json({ ok: false, status: 'error', error: error.message });
      }
      return res.status(200).json({
        ok: true,
        status: 'online',
        project: 'POS Cake (บ้านทุ่ง เบเกอรี่)'
      });
    }

    // 2. GET /api/agent/summary
    if (req.method === 'GET' && route === 'summary') {
      const today = getTodayBangkok();
      const { data, error } = await supabase
        .from('preorders')
        .select(`
          id,
          status,
          total_amount,
          pickup_date,
          preorder_items (
            quantity,
            products ( name )
          )
        `)
        .gte('pickup_date', today)
        .order('pickup_date', { ascending: true });

      if (error) {
        return res.status(500).json({ ok: false, error: error.message });
      }

      const orders = data || [];
      const statusCounts = {
        pending: 0,
        accepted: 0,
        completed: 0,
        cancelled: 0
      };
      let totalItems = 0;
      let totalSales = 0;

      for (const order of orders) {
        const st = order.status || 'pending';
        statusCounts[st] = (statusCounts[st] || 0) + 1;

        if (st !== 'cancelled') {
          totalSales += Number(order.total_amount || 0);
          for (const item of order.preorder_items || []) {
            totalItems += Number(item.quantity || 0);
          }
        }
      }

      return res.status(200).json({
        ok: true,
        fromDate: today,
        totalOrders: orders.length,
        statusCounts,
        totalItems,
        totalSales
      });
    }

    // 3. POST /api/agent/action
    if (req.method === 'POST' && route === 'action') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const { action, date, startDate, endDate } = body;

      if (action === 'get_baking_schedule') {
        const from = startDate || date || getTodayBangkok();
        let query = supabase
          .from('preorders')
          .select(`
            id,
            customer_name,
            pickup_date,
            pickup_time,
            status,
            total_amount,
            preorder_items (
              quantity,
              notes,
              products ( name )
            )
          `)
          .gte('pickup_date', from)
          .neq('status', 'cancelled')
          .order('pickup_date', { ascending: true });

        if (endDate) {
          query = query.lte('pickup_date', endDate);
        }

        const { data, error } = await query;
        if (error) {
          return res.status(500).json({ ok: false, error: error.message });
        }

        const orders = data || [];
        let totalItems = 0;
        const itemSummary = {};

        for (const order of orders) {
          for (const item of order.preorder_items || []) {
            const qty = Number(item.quantity || 0);
            totalItems += qty;
            const name = item.products?.name || 'เค้ก';
            itemSummary[name] = (itemSummary[name] || 0) + qty;
          }
        }

        return res.status(200).json({
          ok: true,
          message: `คิวอบเค้กตั้งแต่วันที่ ${from}${endDate ? ` ถึง ${endDate}` : ''} จำนวน ${orders.length} ออร์เดอร์ (${totalItems} ชิ้น)`,
          data: {
            fromDate: from,
            endDate: endDate || null,
            totalOrders: orders.length,
            totalItems,
            itemSummary,
            orders
          }
        });
      }

      return res.status(400).json({
        ok: false,
        error: `Unsupported action: ${action || 'none'}`
      });
    }

    return res.status(404).json({ ok: false, error: 'Route not found' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
}
