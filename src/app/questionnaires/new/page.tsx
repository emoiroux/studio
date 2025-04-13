'use client';

import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {useState} from 'react';
import {useToast} from "@/hooks/use-toast";
import {useDatabase} from "@/contexts/firebase-context";
import {useRouter} from "next/navigation";

const NewQuestionnairePage = () => {
  const [title, setTitle] = useState('');
  const { toast } = useToast()
    const { database } = useDatabase();
    const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!database) {
      toast({
        variant: 'destructive',
        title: 'Database Error',
        description: 'Firebase database is not initialized.',
      });
      return;
    }

    try {
      const questionnaireRef = database.ref('questionnaires').push();
      await questionnaireRef.set({
        title: title,
        // You can add more fields here as needed, like questions array
      });

      toast({
        title: 'Success',
        description: 'Questionnaire created successfully!',
      });

            router.push('/questionnaires');

    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to create questionnaire: ' + error.message,
      });
      console.error("Error creating questionnaire:", error);
    }
  };

  return (
    <div className="container mx-auto p-4">
      <h1 className="text-2xl font-semibold mb-4">New Questionnaire</h1>
      <form onSubmit={handleSubmit} className="max-w-md">
        <div className="mb-4">
          <label htmlFor="title" className="block text-gray-700 text-sm font-bold mb-2">
            Title:
          </label>
          <Input
            type="text"
            id="title"
            placeholder="Enter questionnaire title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="shadow appearance-none border rounded w-full py-2 px-3 text-gray-700 leading-tight focus:outline-none focus:shadow-outline"
          />
        </div>
        <Button type="submit" className="bg-blue-500 hover:bg-blue-700 text-white font-bold py-2 px-4 rounded focus:outline-none focus:shadow-outline">
          Create Questionnaire
        </Button>
      </form>
    </div>
  );
};

export default NewQuestionnairePage;
