import inquirer from 'inquirer';

const { type } = await inquirer.prompt([
    {
        type: 'list',
        name: 'type',
        message: 'Selecciona el tipo de viaje:',
        choices: [
            'IDA',
            'IDA Y VUELTA', 
            'VUELTA'
        ]
    }
]);

console.log('Seleccionado:', type);
