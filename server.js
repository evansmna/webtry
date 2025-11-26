// server.js - Backend API untuk Wastewater Monitoring System
const express = require('express');
const cors = require('cors');
const http = require('http');
const socketIO = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = socketIO(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// ==================== SQLITE DATABASE ====================
const db = require('./database.js');

// Initialize database
db.initialize().then(() => {
    console.log('✅ Database connected and initialized successfully');
}).catch(err => {
    console.error('❌ Database initialization failed:', err);
});

// ==================== API ENDPOINTS ====================

// Get latest sensor data - SQLITE VERSION
app.get('/api/sensors/latest', async (req, res) => {
    try {
        const row = await db.get(
            'SELECT * FROM sensor_data ORDER BY timestamp DESC LIMIT 1'
        );
        
        if (row) {
            res.json({
                success: true,
                data: {
                    id: row.id,
                    ph_value: parseFloat(row.ph_value) || 0,
                    tds_value: parseInt(row.tds_value) || 0,
                    do_value: parseFloat(row.do_value) || 0,
                    timestamp: row.timestamp
                }
            });
        } else {
            // Return default data jika tidak ada data
            res.json({
                success: true,
                data: {
                    ph_value: 7.0,
                    tds_value: 0,
                    do_value: 0,
                    timestamp: new Date()
                }
            });
        }
    } catch (error) {
        console.error('Error in /api/sensors/latest:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get sensor history with pagination - SQLITE VERSION
app.get('/api/sensors/history', async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 100;
        const offset = parseInt(req.query.offset) || 0;
        
        const rows = await db.all(
            'SELECT * FROM sensor_data ORDER BY timestamp DESC LIMIT ? OFFSET ?',
            [limit, offset]
        );
        
        const countResult = await db.get('SELECT COUNT(*) as total FROM sensor_data');
        const total = countResult.total;
        
        res.json({
            success: true,
            data: rows,
            pagination: {
                total: total,
                limit: limit,
                offset: offset,
                hasMore: offset + limit < total
            }
        });
    } catch (error) {
        console.error('Error in /api/sensors/history:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get sensor statistics - SQLITE VERSION
app.get('/api/sensors/stats', async (req, res) => {
    try {
        const period = req.query.period || 'day';
        console.log(`📈 Fetching stats for period: ${period}`);
        
        let dateCondition = '1=1';
        let dateParam = [];
        
        switch(period) {
            case 'day':
                dateCondition = "DATE(timestamp) = DATE('now')";
                break;
            case 'week':
                dateCondition = "timestamp >= datetime('now', '-7 days')";
                break;
            case 'month':
                dateCondition = "timestamp >= datetime('now', '-30 days')";
                break;
        }
        
        const stats = await db.get(`
            SELECT 
                COUNT(*) as total_readings,
                COALESCE(AVG(ph_value), 0) as avg_ph,
                COALESCE(MIN(ph_value), 0) as min_ph,
                COALESCE(MAX(ph_value), 0) as max_ph,
                COALESCE(AVG(tds_value), 0) as avg_tds,
                COALESCE(MIN(tds_value), 0) as min_tds,
                COALESCE(MAX(tds_value), 0) as max_tds,
                COALESCE(AVG(do_value), 0) as avg_do,
                COALESCE(MIN(do_value), 0) as min_do,
                COALESCE(MAX(do_value), 0) as max_do
            FROM sensor_data
            WHERE ${dateCondition}
        `, dateParam);
        
        console.log(`✅ Stats result:`, stats);
        
        res.json({
            success: true,
            data: stats,
            period: period
        });
    } catch (error) {
        console.error('Error in /api/sensors/stats:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get hourly average for charts - SQLITE VERSION
app.get('/api/sensors/hourly', async (req, res) => {
    try {
        const hours = parseInt(req.query.hours) || 24;
        console.log(`📉 Fetching hourly data for: ${hours} hours`);
        
        const rows = await db.all(`
            SELECT 
                strftime('%Y-%m-%d %H:00:00', timestamp) as hour,
                COALESCE(AVG(ph_value), 0) as avg_ph,
                COALESCE(AVG(tds_value), 0) as avg_tds,
                COALESCE(AVG(do_value), 0) as avg_do,
                COUNT(*) as readings
            FROM sensor_data
            WHERE timestamp >= datetime('now', ? || ' hours')
            GROUP BY hour
            ORDER BY hour ASC
        `, [`-${hours}`]);
        
        console.log(`✅ Hourly data found: ${rows.length} time periods`);
        
        res.json({
            success: true,
            data: rows
        });
    } catch (error) {
        console.error('Error in /api/sensors/hourly:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Add new sensor data - SQLITE VERSION
app.post('/api/sensors', async (req, res) => {
    try {
        const { ph, tds, doValue } = req.body;
        
        if (ph === undefined || tds === undefined || doValue === undefined) {
            return res.status(400).json({
                success: false,
                error: 'Missing required fields: ph, tds, doValue'
            });
        }
        
        const result = await db.run(
            'INSERT INTO sensor_data (ph_value, tds_value, do_value) VALUES (?, ?, ?)',
            [ph, tds, doValue]
        );
        
        const newData = {
            id: result.lastID,
            ph_value: ph,
            tds_value: tds,
            do_value: doValue,
            timestamp: new Date()
        };
        
        // Broadcast ke semua client
        io.emit('sensor_update', newData);
        
        // Log activity
        await db.run(
            'INSERT INTO activity_log (activity_type, description) VALUES (?, ?)',
            ['sensor_update', `New sensor data: pH=${ph}, TDS=${tds}, DO=${doValue}`]
        );
        
        res.json({
            success: true,
            data: newData,
            message: 'Sensor data saved successfully'
        });
    } catch (error) {
        console.error('Error in /api/sensors POST:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get all pump status - SQLITE VERSION
app.get('/api/pumps', async (req, res) => {
    try {
        const rows = await db.all('SELECT * FROM pump_status');
        res.json({
            success: true,
            data: rows
        });
    } catch (error) {
        console.error('Error in /api/pumps:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Update pump status - SQLITE VERSION
app.put('/api/pumps/:pumpName', async (req, res) => {
    try {
        const { pumpName } = req.params;
        const { status } = req.body;
        
        console.log(`🔄 Updating pump ${pumpName} to status: ${status}`);
        
        await db.run(
            'UPDATE pump_status SET status = ?, last_updated = CURRENT_TIMESTAMP WHERE pump_name = ?',
            [status, pumpName]
        );
        
        const updatedPump = await db.get(
            'SELECT * FROM pump_status WHERE pump_name = ?',
            [pumpName]
        );
        
        console.log('✅ Pump updated:', updatedPump);
        
        // Broadcast ke semua client
        io.emit('pump_update', updatedPump);
        
        // Log activity
        await db.run(
            'INSERT INTO activity_log (activity_type, description) VALUES (?, ?)',
            ['pump_update', `${pumpName} status changed to ${status ? 'ON' : 'OFF'}`]
        );
        
        res.json({
            success: true,
            data: updatedPump
        });
    } catch (error) {
        console.error('Error updating pump:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get system configuration - SQLITE VERSION
app.get('/api/config', async (req, res) => {
    try {
        const rows = await db.all('SELECT * FROM system_config');
        const config = {};
        rows.forEach(row => {
            config[row.config_key] = row.config_value;
        });
        res.json({
            success: true,
            data: config
        });
    } catch (error) {
        console.error('Error in /api/config:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Update system configuration - SQLITE VERSION
app.put('/api/config/:key', async (req, res) => {
    try {
        const { key } = req.params;
        const { value } = req.body;
        
        await db.run(
            'UPDATE system_config SET config_value = ? WHERE config_key = ?',
            [value, key]
        );
        
        // Log activity
        await db.run(
            'INSERT INTO activity_log (activity_type, description) VALUES (?, ?)',
            ['config_update', `Configuration ${key} changed to ${value}`]
        );
        
        // Broadcast ke semua client
        io.emit('config_update', { key, value });
        
        res.json({
            success: true,
            data: { key, value }
        });
    } catch (error) {
        console.error('Error in /api/config PUT:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get current control mode - SQLITE VERSION
app.get('/api/control-mode', async (req, res) => {
    try {
        const row = await db.get(
            'SELECT config_value FROM system_config WHERE config_key = ?',
            ['operation_mode']
        );
        
        if (row) {
            res.json({
                success: true,
                data: {
                    mode: row.config_value
                }
            });
        } else {
            res.status(404).json({
                success: false,
                error: 'Control mode not found'
            });
        }
    } catch (error) {
        console.error('Error in /api/control-mode GET:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Update control mode - SQLITE VERSION
app.put('/api/control-mode', async (req, res) => {
    try {
        const { mode } = req.body;
        
        // Validate mode
        const validModes = ['auto', 'manual'];
        if (!validModes.includes(mode)) {
            return res.status(400).json({
                success: false,
                error: 'Invalid mode. Must be "auto" or "manual"'
            });
        }
        
        await db.run(
            'UPDATE system_config SET config_value = ? WHERE config_key = ?',
            [mode, 'operation_mode']
        );
        
        // Broadcast ke semua client
        io.emit('control_mode_update', { mode });
        
        // Log activity
        await db.run(
            'INSERT INTO activity_log (activity_type, description) VALUES (?, ?)',
            ['control_mode_update', `Control mode changed to ${mode}`]
        );
        
        res.json({
            success: true,
            data: { mode }
        });
    } catch (error) {
        console.error('Error in /api/control-mode PUT:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get activity log with filtering - SQLITE VERSION
app.get('/api/logs', async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 50;
        const type = req.query.type; // sensor_update, pump_update, config_update
        
        let query = 'SELECT * FROM activity_log';
        let params = [];
        
        if (type) {
            query += ' WHERE activity_type = ?';
            params.push(type);
        }
        
        query += ' ORDER BY timestamp DESC LIMIT ?';
        params.push(limit);
        
        const rows = await db.all(query, params);
        res.json({
            success: true,
            data: rows
        });
    } catch (error) {
        console.error('Error in /api/logs:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Export data to CSV - SQLITE VERSION
app.get('/api/export/csv', async (req, res) => {
    try {
        const startDate = req.query.startDate;
        const endDate = req.query.endDate;
        
        let query = 'SELECT * FROM sensor_data';
        let params = [];
        
        if (startDate && endDate) {
            query += ' WHERE timestamp BETWEEN ? AND ?';
            params.push(startDate, endDate);
        }
        
        query += ' ORDER BY timestamp DESC';
        
        const rows = await db.all(query, params);
        
        // Convert to CSV
        let csv = 'ID,pH Value,TDS Value,DO Value,Timestamp\n';
        rows.forEach(row => {
            csv += `${row.id},${row.ph_value},${row.tds_value},${row.do_value},${row.timestamp}\n`;
        });
        
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename=sensor_data.csv');
        res.send(csv);
    } catch (error) {
        console.error('Error in /api/export/csv:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Delete old data (cleanup) - SQLITE VERSION
app.delete('/api/sensors/cleanup', async (req, res) => {
    try {
        const days = parseInt(req.query.days) || 30;
        
        const result = await db.run(
            "DELETE FROM sensor_data WHERE timestamp < datetime('now', ? || ' days')",
            [`-${days}`]
        );
        
        await db.run(
            'INSERT INTO activity_log (activity_type, description) VALUES (?, ?)',
            ['data_cleanup', `Deleted records older than ${days} days`]
        );
        
        res.json({
            success: true,
            message: `Cleanup completed`,
            deletedRows: result.changes
        });
    } catch (error) {
        console.error('Error in /api/sensors/cleanup:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// ==================== AUTOMATIC CONTROL LOGIC ====================
async function checkAndControlPumps(sensorData) {
    try {
        const configRows = await db.all('SELECT * FROM system_config');
        const config = {};
        configRows.forEach(row => {
            config[row.config_key] = parseFloat(row.config_value);
        });
        
        // Check if in auto mode
        if (config.operation_mode !== 'auto') return;
        
        const { ph_value, tds_value, do_value } = sensorData;
        
        // Control pH Pump
        const phPumpStatus = ph_value < config.ph_min || ph_value > config.ph_max;
        await updatePumpIfChanged('phPump', phPumpStatus);
        
        // Control TDS Pump
        const tdsPumpStatus = tds_value > config.tds_max;
        await updatePumpIfChanged('tdsPump', tdsPumpStatus);
        
        // Control Box Pump
        const boxPumpStatus = ph_value >= config.ph_min && 
                              ph_value <= config.ph_max && 
                              tds_value <= config.tds_max;
        await updatePumpIfChanged('boxPump', boxPumpStatus);
        
        // Control Final Pump
        const finalPumpStatus = do_value >= config.do_min;
        await updatePumpIfChanged('finalPump', finalPumpStatus);
        
        // Control Aerator
        const aeratorStatus = do_value < config.do_min;
        await updatePumpIfChanged('aerator', aeratorStatus);
        
    } catch (error) {
        console.error('Error in automatic control:', error);
    }
}

async function updatePumpIfChanged(pumpName, newStatus) {
    const row = await db.get(
        'SELECT status FROM pump_status WHERE pump_name = ?',
        [pumpName]
    );
    
    if (row && row.status !== newStatus) {
        await db.run(
            'UPDATE pump_status SET status = ?, last_updated = CURRENT_TIMESTAMP WHERE pump_name = ?',
            [newStatus, pumpName]
        );
        
        const updatedRow = await db.get(
            'SELECT * FROM pump_status WHERE pump_name = ?',
            [pumpName]
        );
        
        // Log the change
        await db.run(
            'INSERT INTO activity_log (activity_type, description) VALUES (?, ?)',
            ['pump_auto_update', `${pumpName} automatically changed to ${newStatus ? 'ON' : 'OFF'}`]
        );
        
        io.emit('pump_update', updatedRow);
    }
}

// ==================== WEBSOCKET ====================
io.on('connection', (socket) => {
    console.log('Client connected:', socket.id);
    
    socket.on('disconnect', () => {
        console.log('Client disconnected:', socket.id);
    });
    
    // Handle sensor data from IoT device (auto-save to database)
    socket.on('sensor_data', async (data) => {
        try {
            const result = await db.run(
                'INSERT INTO sensor_data (ph_value, tds_value, do_value) VALUES (?, ?, ?)',
                [data.ph, data.tds, data.do]
            );
            
            const newData = {
                id: result.lastID,
                ph_value: data.ph,
                tds_value: data.tds,
                do_value: data.do,
                timestamp: new Date()
            };
            
            // Broadcast to all clients
            io.emit('sensor_update', newData);
            
            // Log activity
            await db.run(
                'INSERT INTO activity_log (activity_type, description) VALUES (?, ?)',
                ['sensor_update', `Sensor data received via WebSocket: pH=${data.ph}, TDS=${data.tds}, DO=${data.do}`]
            );
            
            // Check and control pumps automatically
            await checkAndControlPumps(newData);
            
        } catch (error) {
            console.error('Error saving sensor data:', error);
            socket.emit('error', { message: 'Failed to save sensor data' });
        }
    });
});

// ==================== SCHEDULED TASKS ====================
// Auto cleanup old data setiap hari
setInterval(async () => {
    try {
        const result = await db.run(
            "DELETE FROM sensor_data WHERE timestamp < datetime('now', '-90 days')"
        );
        
        if (result.changes > 0) {
            console.log(`Auto cleanup: Deleted ${result.changes} old records`);
            await db.run(
                'INSERT INTO activity_log (activity_type, description) VALUES (?, ?)',
                ['auto_cleanup', `Auto deleted ${result.changes} records older than 90 days`]
            );
        }
    } catch (error) {
        console.error('Auto cleanup error:', error);
    }
}, 24 * 60 * 60 * 1000); // Run every 24 hours

// ==================== SERVER START ====================
const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
    console.log(`
    ╔═══════════════════════════════════════════════╗
    ║  Wastewater Monitoring System - Backend      ║
    ║  Server running on port ${PORT}                 ║
    ║  http://localhost:${PORT}                       ║
    ║  Database: SQLite                            ║
    ║  Environment: ${process.env.NODE_ENV || 'development'} ║
    ╚═══════════════════════════════════════════════╝
    `);
});

// Graceful shutdown
process.on('SIGTERM', async () => {
    console.log('SIGTERM signal received: closing HTTP server');
    server.close(async () => {
        console.log('HTTP server closed');
    });
});