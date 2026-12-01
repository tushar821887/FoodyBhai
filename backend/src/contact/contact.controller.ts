import { Controller, Post, Get, Body } from '@nestjs/common';
import { ContactService } from './contact.service';
import { CreateContactDto } from './dto/create-contact.dto';

@Controller('contact')
export class ContactController {
  constructor(private readonly contactService: ContactService) {}

  @Post()
  async createMessage(@Body() createContactDto: CreateContactDto) {
    return this.contactService.create({
      name: createContactDto.name,
      email: createContactDto.email || 'Not provided',
      phone: createContactDto.phone || 'Not provided',
      message: createContactDto.message,
    });
  }

  @Get()
  async getAllMessages() {
    return this.contactService.findAll();
  }
}
