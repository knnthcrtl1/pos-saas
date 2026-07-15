-- Runs once on first boot via /docker-entrypoint-initdb.d (connected to default "pos" DB).
CREATE DATABASE pos_catalog;
CREATE DATABASE pos_inventory;
CREATE DATABASE pos_orders;
-- Broker database for the LISTEN/NOTIFY event bus (holds no tables).
CREATE DATABASE pos_bus;
