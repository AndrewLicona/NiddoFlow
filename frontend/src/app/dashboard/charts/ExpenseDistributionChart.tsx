'use client'

import DonutBreakdown from './DonutBreakdown'

export default function ExpenseDistributionChart({ data }: { data: { name: string; value: number }[] }) {
    return <DonutBreakdown data={data} empty="No hay gastos este mes." others="Otras categorías" />
}
