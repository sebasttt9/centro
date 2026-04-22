# Alembic migration script for initial schema
# Use: alembic revision --autogenerate -m "Initial schema"

from alembic import op
import sqlalchemy as sa

def upgrade():
    op.create_table('roles',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('nombre', sa.String(length=50), nullable=False, unique=True)
    )
    op.create_table('usuarios',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('username', sa.String(length=50), nullable=False, unique=True),
        sa.Column('password_hash', sa.String(length=255), nullable=False),
        sa.Column('nombre_completo', sa.String(length=100), nullable=False),
        sa.Column('rol_id', sa.Integer(), sa.ForeignKey('roles.id')),
        sa.Column('activo', sa.Boolean(), default=True),
        sa.Column('creado_en', sa.TIMESTAMP(), server_default=sa.func.now())
    )
    op.create_table('agentes',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('nombre', sa.String(length=100), nullable=False),
        sa.Column('activo', sa.Boolean(), default=True),
        sa.Column('creado_en', sa.TIMESTAMP(), server_default=sa.func.now())
    )
    op.create_table('turnos',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('codigo', sa.String(length=2), nullable=False),
        sa.Column('descripcion', sa.String(length=50), nullable=False),
        sa.Column('hora_inicio', sa.Time(), nullable=False),
        sa.Column('hora_fin', sa.Time(), nullable=False)
    )
    op.create_table('motivos',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('nombre', sa.String(length=100), nullable=False),
        sa.Column('descripcion', sa.Text())
    )
    op.create_table('horas_mensuales',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('agente_id', sa.Integer(), sa.ForeignKey('agentes.id')),
        sa.Column('anio', sa.Integer(), nullable=False),
        sa.Column('mes', sa.Integer(), nullable=False),
        sa.Column('dia', sa.Integer(), nullable=False),
        sa.Column('turno_id', sa.Integer(), sa.ForeignKey('turnos.id')),
        sa.Column('motivo_id', sa.Integer(), sa.ForeignKey('motivos.id')),
        sa.Column('horas_extras', sa.Numeric(5,2), default=0),
        sa.Column('horas_suplementarias', sa.Numeric(5,2), default=0),
        sa.Column('horas_100', sa.Numeric(5,2), default=0),
        sa.Column('horas_50', sa.Numeric(5,2), default=0),
        sa.Column('horas_nocturnas', sa.Numeric(5,2), default=0),
        sa.Column('horas_25', sa.Numeric(5,2), default=0),
        sa.Column('creado_en', sa.TIMESTAMP(), server_default=sa.func.now()),
        sa.UniqueConstraint('agente_id', 'anio', 'mes', 'dia', name='_agente_fecha_uc')
    )
    op.create_table('resumen_motivo',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('agente_id', sa.Integer(), sa.ForeignKey('agentes.id')),
        sa.Column('anio', sa.Integer(), nullable=False),
        sa.Column('mes', sa.Integer(), nullable=False),
        sa.Column('motivo_id', sa.Integer(), sa.ForeignKey('motivos.id')),
        sa.Column('horas', sa.Numeric(5,2), default=0),
        sa.Column('costo', sa.Numeric(10,2), default=0),
        sa.Column('creado_en', sa.TIMESTAMP(), server_default=sa.func.now()),
        sa.UniqueConstraint('agente_id', 'anio', 'mes', 'motivo_id', name='_agente_mes_motivo_uc')
    )
    op.create_table('acumulado_anual',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('agente_id', sa.Integer(), sa.ForeignKey('agentes.id')),
        sa.Column('anio', sa.Integer(), nullable=False),
        sa.Column('total_horas_extras', sa.Numeric(6,2), default=0),
        sa.Column('total_horas_suplementarias', sa.Numeric(6,2), default=0),
        sa.Column('total_horas_100', sa.Numeric(6,2), default=0),
        sa.Column('total_horas_50', sa.Numeric(6,2), default=0),
        sa.Column('total_horas_nocturnas', sa.Numeric(6,2), default=0),
        sa.Column('total_horas_25', sa.Numeric(6,2), default=0),
        sa.Column('total_horas_100_sin_nocturnas', sa.Numeric(6,2), default=0),
        sa.Column('creado_en', sa.TIMESTAMP(), server_default=sa.func.now()),
        sa.UniqueConstraint('agente_id', 'anio', name='_agente_anio_uc')
    )
    op.create_table('auditoria',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('usuario_id', sa.Integer(), sa.ForeignKey('usuarios.id')),
        sa.Column('accion', sa.String(length=100), nullable=False),
        sa.Column('descripcion', sa.Text()),
        sa.Column('fecha', sa.TIMESTAMP(), server_default=sa.func.now())
    )
    op.create_index('idx_horas_mensuales_agente_mes', 'horas_mensuales', ['agente_id', 'anio', 'mes'])
    op.create_index('idx_resumen_motivo_agente_mes', 'resumen_motivo', ['agente_id', 'anio', 'mes'])
    op.create_index('idx_acumulado_anual_agente', 'acumulado_anual', ['agente_id', 'anio'])

def downgrade():
    op.drop_index('idx_acumulado_anual_agente', table_name='acumulado_anual')
    op.drop_index('idx_resumen_motivo_agente_mes', table_name='resumen_motivo')
    op.drop_index('idx_horas_mensuales_agente_mes', table_name='horas_mensuales')
    op.drop_table('auditoria')
    op.drop_table('acumulado_anual')
    op.drop_table('resumen_motivo')
    op.drop_table('horas_mensuales')
    op.drop_table('motivos')
    op.drop_table('turnos')
    op.drop_table('agentes')
    op.drop_table('usuarios')
    op.drop_table('roles')
