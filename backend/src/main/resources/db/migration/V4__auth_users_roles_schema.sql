CREATE TABLE IF NOT EXISTS roles (
    id VARCHAR(36) PRIMARY KEY,
    name VARCHAR(32) NOT NULL UNIQUE,
    description VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(36) PRIMARY KEY,
    employee_id VARCHAR(64) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    email VARCHAR(255) UNIQUE,
    role_id VARCHAR(36) NOT NULL REFERENCES roles(id),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_employee_id ON users(employee_id);
CREATE INDEX IF NOT EXISTS idx_users_role_id ON users(role_id);

INSERT INTO roles (id, name, description) VALUES
    ('role-maker-001', 'MAKER', 'Chuyen vien tham dinh ho so va chung tu'),
    ('role-checker-001', 'CHECKER', 'Kiem soat vien phe duyet ho so'),
    ('role-admin-001', 'ADMIN', 'Quan tri vien he thong')
ON CONFLICT (name) DO NOTHING;

INSERT INTO users (id, employee_id, password_hash, full_name, email, role_id, is_active) VALUES
    ('user-maker-001', 'maker01', '$2a$10$MXZ54hMm9WykEIhxvwxKnOMRXvn4s/R9unKRuts/DUJZruvfrEFfa', 'Nguyen Van Maker', 'maker01@unit.vn', 'role-maker-001', TRUE),
    ('user-checker-001', 'checker01', '$2a$10$MXZ54hMm9WykEIhxvwxKnOMRXvn4s/R9unKRuts/DUJZruvfrEFfa', 'Tran Thi Checker', 'checker01@unit.vn', 'role-checker-001', TRUE),
    ('user-admin-001', 'admin01', '$2a$10$MXZ54hMm9WykEIhxvwxKnOMRXvn4s/R9unKRuts/DUJZruvfrEFfa', 'Le Quan Tri', 'admin01@unit.vn', 'role-admin-001', TRUE)
ON CONFLICT (employee_id) DO NOTHING;
