from alembic import op
import sqlalchemy as sa


def upgrade():
    op.create_table(
        'asignaciones_calendario',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('agente_id', sa.Integer(), sa.ForeignKey('agentes.id'), nullable=False),
        sa.Column('modulo_calendario', sa.String(length=50), nullable=False),
        sa.Column('clase_turno', sa.String(length=10), nullable=False),
        sa.Column('codigo_identificacion', sa.String(length=20), nullable=False),
        sa.Column('color_identificacion', sa.String(length=20), nullable=False),
        sa.Column('fecha_inicio', sa.Date(), nullable=False),
        sa.Column('fecha_fin', sa.Date(), nullable=False),
        sa.Column('activo', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('creado_en', sa.TIMESTAMP(), server_default=sa.func.now()),
    )
    op.create_index('ix_asignaciones_calendario_id', 'asignaciones_calendario', ['id'])
    op.create_index('ix_asignaciones_calendario_agente_id', 'asignaciones_calendario', ['agente_id'])
    op.create_index('ix_asignaciones_calendario_modulo', 'asignaciones_calendario', ['modulo_calendario'])


def downgrade():
    op.drop_index('ix_asignaciones_calendario_modulo', table_name='asignaciones_calendario')
    op.drop_index('ix_asignaciones_calendario_agente_id', table_name='asignaciones_calendario')
    op.drop_index('ix_asignaciones_calendario_id', table_name='asignaciones_calendario')
    op.drop_table('asignaciones_calendario')
