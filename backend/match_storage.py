"""Open PostgreSQL connections for match schemas and the account registry.

The match repository owns the tables. This file handles connection lifetime,
SQL placeholders, and transactions for the optional PostgreSQL backend.
"""

from contextlib import contextmanager

from backend import config


class StorageError(RuntimeError):
    """Report a database failure without exposing the connection string."""


class PostgresDatabase:
    def __init__(self, connection):
        self.connection = connection

    def execute(self, query, parameters=()):
        return self.connection.execute(query.replace("?", "%s"), parameters)

    def executemany(self, query, parameters):
        with self.connection.cursor() as cursor:
            cursor.executemany(query.replace("?", "%s"), parameters)

    def transaction(self):
        return self.connection.transaction()


def open_postgres(path, *, existing=False):
    account_id = "default" if path == config.MATCH_DATABASE else path.parent.name
    return open_postgres_schema(f"match_atlas_{account_id}", existing=existing)


@contextmanager
def open_postgres_schema(schema, *, existing=False):
    try:
        import psycopg
        from psycopg import sql
    except ImportError as exc:
        raise StorageError("Install requirements-postgres.txt to use PostgreSQL.") from exc

    identifier = sql.Identifier(schema)
    try:
        with psycopg.connect(config.MATCH_ATLAS_POSTGRES_DSN, autocommit=True) as connection:
            if not existing:
                # Concurrent initializers must serialize schema creation.
                with connection.transaction():
                    connection.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (schema,))
                    connection.execute(sql.SQL("CREATE SCHEMA IF NOT EXISTS {}").format(identifier))
            connection.execute(sql.SQL("SET search_path TO {}, pg_catalog").format(identifier))
            yield PostgresDatabase(connection)
    except psycopg.Error as exc:
        raise StorageError(f"PostgreSQL operation failed ({type(exc).__name__}).") from exc
