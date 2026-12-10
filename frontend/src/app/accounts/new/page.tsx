import { createClient } from '@/utils/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { createAccount } from '../actions'
import { SubmitButton } from '@/components/ui/molecules/SubmitButton';
import { PageHeader } from '@/components/ui/molecules/PageHeader';
import { Card } from '@/components/ui/molecules/Card';
import { Button } from '@/components/ui/atoms/Button';
import { InputField } from '@/components/ui/molecules/InputField';

export default async function NewAccountPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
    const supabase = await createClient()
    const { data: { session } } = await supabase.auth.getSession()

    if (!session) redirect('/login')
    const isCard = (await searchParams).kind === 'credit_card'

    return (
        <main className="max-w-2xl mx-auto p-4 md:p-8">
            <PageHeader
                title={isCard ? 'Nueva tarjeta de crédito' : 'Nueva Cuenta'}
                description={isCard ? 'Configura el cupo y los días de corte y pago de tu tarjeta.' : 'Crea una cuenta para registrar tus movimientos (Ej. Efectivo, Banco, Ahorros).'}
                backHref="/accounts"
            />

            <Card variant="glass" className="mt-8">
                <form action={createAccount} className="space-y-6">
                    {isCard && <input type="hidden" name="kind" value="credit_card" />}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* Name */}
                        <div className="md:col-span-2">
                            <InputField
                                label="Nombre de la Cuenta"
                                name="name"
                                required
                                placeholder="Ej. Billetera Principal, Ahorros Bancolombia..."
                            />
                        </div>

                        {/* Type */}
                        <div className="md:col-span-1">
                            <InputField
                                label="Tipo de Propiedad"
                                name="type"
                                as="select"
                            >
                                <option value="personal">Personal (Sólo yo)</option>
                                <option value="joint">Familiar (Visible para todos)</option>
                            </InputField>
                        </div>

                        {isCard ? <>
                            <InputField label="Cupo total" name="credit_limit" type="number" step="0.01" min="0.01" required />
                            <InputField label="Día de corte" name="statement_day" type="number" min="1" max="31" required />
                            <InputField label="Día límite de pago" name="payment_day" type="number" min="1" max="31" required />
                            <InputField label="Deuda actual al agregar la tarjeta" name="opening_debt" type="number" min="0" step="0.01" defaultValue="0" />
                        </> : <div className="md:col-span-1">
                            <InputField
                                label="Saldo Inicial"
                                name="balance"
                                type="number"
                                step="0.01"
                                defaultValue="0.00"
                                placeholder="0.00"
                            />
                        </div>}
                    </div>

                    <div className="flex justify-end space-x-3 pt-6 border-t border-gray-100">
                        <Link href="/accounts">
                            <Button variant="ghost" type="button">
                                Cancelar
                            </Button>
                        </Link>
                        <SubmitButton>
                            {isCard ? 'Crear tarjeta' : 'Crear Cuenta'}
                        </SubmitButton>
                    </div>
                </form>
            </Card>
        </main>
    )
}
