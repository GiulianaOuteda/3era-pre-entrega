const nodemailer = require('nodemailer');

// Crear el transporte de correo
let transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: 'giulianaouteda33@gmail.com',  // Tu correo de Gmail
        pass: 'jefv azrn jazs trsb'          // La contraseña de aplicación generada
    },
    tls: {
        rejectUnauthorized: false  // Aceptar certificados autofirmados
    }
});

// Definir las opciones del correo
let mailOptions = {
    from: 'giulianaouteda33@gmail.com', // Tu correo de Gmail
    to: 'giulianaouteda33@gmail.com',     // El correo del destinatario (puede ser tuyo también)
    subject: 'Correo de prueba',        // Asunto del correo
    text: '¡Hola! Este es un correo de prueba enviado con Nodemailer.',  // Cuerpo del correo
};

// Enviar el correo
transporter.sendMail(mailOptions, (error, info) => {
    if (error) {
        return console.log('Error al enviar el correo:', error);
    }
    console.log('Correo enviado con éxito: ' + info.response);
});