// database.js - SQLite Database untuk Render
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

class Database {
    constructor() {
        // DI RENDER, gunakan /tmp folder karena bisa write
        // DI LOCAL, gunakan folder project
        this.dbPath = process.env.NODE_ENV === 'production' 
            ? '/tmp/wastewater.db' 
            : path.join(__dirname, 'wastewater.db');
        
        console.log(`📁 Database path: ${this.dbPath}`);
        this.db = new sqlite3.Database(this.dbPath);
    }

    async initialize() {
        try {
            console.log('🔄 Creating database tables...');
            
            // 1. Buat tabel sensor_data
            await this.run(`CREATE TABLE IF NOT EXISTS sensor_data (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ph_value REAL,
                tds_value INTEGER,
                do_value REAL,
                timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
            )`);

            // 2. Buat tabel pump_status
            await this.run(`CREATE TABLE IF NOT EXISTS pump_status (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                pump_name TEXT UNIQUE,
                status BOOLEAN DEFAULT 0,
                last_updated DATETIME DEFAULT CURRENT_TIMESTAMP
            )`);

            // 3. Buat tabel system_config
            await this.run(`CREATE TABLE IF NOT EXISTS system_config (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                config_key TEXT UNIQUE,
                config_value TEXT
            )`);

            // 4. Buat tabel activity_log
            await this.run(`CREATE TABLE IF NOT EXISTS activity_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                activity_type TEXT,
                description TEXT,
                timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
            )`);

            console.log('✅ All tables created successfully');

            // 5. Insert data default untuk pompa
            console.log('🔄 Inserting default pump data...');
            await this.run(`INSERT OR IGNORE INTO pump_status (pump_name, status) VALUES 
                ('phPump', 0), 
                ('tdsPump', 0), 
                ('boxPump', 0), 
                ('finalPump', 0), 
                ('aerator', 0)`);

            // 6. Insert konfigurasi default
            console.log('🔄 Inserting default configuration...');
            await this.run(`INSERT OR IGNORE INTO system_config (config_key, config_value) VALUES 
                ('operation_mode', 'auto'),
                ('ph_min', '6.5'), 
                ('ph_max', '8.5'),
                ('tds_max', '650'), 
                ('do_min', '2.0')`);

            // 7. Insert sample data jika tabel kosong
            const sensorCount = await this.get('SELECT COUNT(*) as count FROM sensor_data');
            if (sensorCount.count === 0) {
                console.log('🔄 Inserting sample sensor data...');
                await this.run(`INSERT INTO sensor_data (ph_value, tds_value, do_value) VALUES 
                    (7.2, 350, 6.8), 
                    (7.1, 380, 6.5), 
                    (7.3, 320, 7.0),
                    (6.9, 420, 6.2),
                    (7.4, 290, 7.2)`);
            }

            // 8. Insert sample logs
            const logCount = await this.get('SELECT COUNT(*) as count FROM activity_log');
            if (logCount.count === 0) {
                console.log('🔄 Inserting sample activity logs...');
                await this.run(`INSERT INTO activity_log (activity_type, description) VALUES 
                    ('system_start', 'Sistem wastewater monitoring dimulai'),
                    ('sensor_update', 'Data sensor awal dimuat')`);
            }

            console.log('🎉 Database initialization completed!');

        } catch (error) {
            console.error('❌ Database initialization error:', error);
        }
    }

    // ==================== HELPER METHODS ====================

    run(sql, params = []) {
        return new Promise((resolve, reject) => {
            this.db.run(sql, params, function(err) {
                if (err) {
                    console.error('SQL Error:', err);
                    reject(err);
                } else {
                    resolve(this);
                }
            });
        });
    }

    get(sql, params = []) {
        return new Promise((resolve, reject) => {
            this.db.get(sql, params, (err, row) => {
                if (err) {
                    console.error('SQL Error:', err);
                    reject(err);
                } else {
                    resolve(row);
                }
            });
        });
    }

    all(sql, params = []) {
        return new Promise((resolve, reject) => {
            this.db.all(sql, params, (err, rows) => {
                if (err) {
                    console.error('SQL Error:', err);
                    reject(err);
                } else {
                    resolve(rows);
                }
            });
        });
    }

    // Close database connection
    close() {
        this.db.close();
    }
}

// Export instance database
const database = new Database();
module.exports = database;