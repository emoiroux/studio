
import 'package:flutter/material.dart';

void main() {
  runApp(MyApp());
}

class MyApp extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'SecureAssess Questionnaire',
      theme: ThemeData(
        primarySwatch: Colors.blue,
      ),
      home: QuestionnairePage(),
    );
  }
}

class QuestionnairePage extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text('Security Questionnaire'),
      ),
      body: Padding(
        padding: const EdgeInsets.all(16.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text(
              'Question 1: Do you use multi-factor authentication?',
              style: TextStyle(fontSize: 18.0, fontWeight: FontWeight.bold),
            ),
            SizedBox(height: 10),
            // Add radio buttons or other input methods here

            SizedBox(height: 20),
            ElevatedButton(
              onPressed: () {
                // Handle submission
              },
              child: Text('Submit'),
            ),
          ],
        ),
      ),
    );
  }
}
